import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

/**
 * Логіка blue-green агента (deploy/agent.sh) з фальшивим `docker`: справжній Docker тут не
 * потрібен — перевіряється порядок дій і що трафік не йде на неготову версію.
 */
const agent = join(import.meta.dirname, '..', '..', 'deploy', 'agent.sh');
const root = mkdtempSync(join(tmpdir(), 'dilymo-agent-'));
after(() => rmSync(root, { recursive: true, force: true }));

const fakeDocker = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
case "$1" in
  pull) exit 0 ;;
  image)
    if [[ "$*" == *RepoDigests* ]]; then echo "$FAKE_DIGEST"; else echo "$FAKE_SHA"; fi ;;
  inspect) echo "$FAKE_HEALTH" ;;
  logs) echo "fake logs" ;;
  compose)
    if [[ "$*" == *" ps -q "* ]]; then echo "cid-\${@: -1}"; fi
    if [[ "$*" == *"wget"* ]]; then echo "{\\"version\\":\\"$FAKE_SHA\\"}"; fi
    exit 0 ;;
esac
`;

const setup = () => {
  const dir = mkdtempSync(join(root, 'deploy-'));
  const bin = join(dir, 'bin');
  spawnSync('mkdir', ['-p', bin]);
  writeFileSync(join(bin, 'docker'), fakeDocker);
  chmodSync(join(bin, 'docker'), 0o755);
  writeFileSync(join(dir, 'app.env'), 'SITE_ADDRESS=test.sslip.io\n');
  return { dir, bin, log: join(dir, 'docker.log') };
};

const run = (
  env: { dir: string; bin: string; log: string },
  digest: string,
  health = 'healthy',
) => {
  writeFileSync(env.log, '');
  const result = spawnSync('bash', [agent], {
    env: {
      ...process.env,
      PATH: `${env.bin}:${process.env.PATH}`,
      DEPLOY_DIR: env.dir,
      DRAIN_SECONDS: '0',
      HEALTH_TIMEOUT: '1',
      FAKE_LOG: env.log,
      FAKE_DIGEST: digest,
      FAKE_SHA: `sha-of-${digest.slice(-4)}`,
      FAKE_HEALTH: health,
    },
    encoding: 'utf8',
  });
  const calls = readFileSync(env.log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => l.replace(/^compose .*-f \S+ /, 'compose '));
  const state = (f: string) =>
    existsSync(join(env.dir, 'state', f))
      ? readFileSync(join(env.dir, 'state', f), 'utf8').trim()
      : '';
  return { status: result.status, out: result.stdout + result.stderr, calls, state };
};

describe('deploy/agent.sh — blue-green', () => {
  const env = setup();

  test('перше розгортання: blue, міграції на старті, потім indexes і data', () => {
    const r = run(env, 'img@sha256:aaaa');
    assert.equal(r.status, 0, r.out);
    assert.equal(r.state('active_color'), 'blue');
    assert.match(r.state('upstream.caddy'), /reverse_proxy app_blue:3000/);
    assert.equal(r.state('current_image'), 'img@sha256:aaaa');
    const order = r.calls.filter((c) =>
      /^compose (up|stop|exec -T caddy caddy reload|run)/.test(c),
    );
    assert.deepEqual(order, [
      'compose up -d --wait db',
      'compose up -d --no-deps --force-recreate app_blue',
      'compose up -d --no-recreate caddy',
      'compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile',
      'compose run --rm --no-deps app_blue indexes',
      'compose run --rm --no-deps app_blue data',
    ]);
  });

  test('той самий digest → нічого не робить', () => {
    const r = run(env, 'img@sha256:aaaa');
    assert.equal(r.status, 0);
    assert.deepEqual(
      r.calls.filter((c) => c.startsWith('compose')),
      [],
    );
  });

  test('новий образ → green; blue зупиняється лише ПІСЛЯ перемикання трафіку', () => {
    const r = run(env, 'img@sha256:bbbb');
    assert.equal(r.status, 0, r.out);
    assert.equal(r.state('active_color'), 'green');
    assert.match(r.state('upstream.caddy'), /app_green/);
    assert.match(r.state('images.env'), /APP_IMAGE_GREEN=img@sha256:bbbb/);
    const db = r.calls.indexOf('compose up -d --wait db');
    const green = r.calls.indexOf('compose up -d --no-deps --force-recreate app_green');
    assert.ok(db >= 0 && green > db, 'БД піднята до старту нового кольору');
    const reload = r.calls.findIndex((c) => c.includes('caddy reload'));
    const stopBlue = r.calls.findIndex((c) => c === 'compose stop app_blue');
    assert.ok(reload >= 0 && stopBlue > reload, 'старий колір гаситься після перемикання');
  });

  test('нова версія не стала healthy → трафік лишається на старій, повтору немає', () => {
    const r = run(env, 'img@sha256:cccc', 'unhealthy');
    assert.equal(r.status, 1);
    assert.equal(r.state('active_color'), 'green', 'активний колір не змінився');
    assert.match(r.state('upstream.caddy'), /app_green/, 'Caddy не перемикався');
    assert.ok(r.calls.includes('compose stop app_blue'), 'невдалий колір зупинено');
    assert.ok(!r.calls.some((c) => c.includes('caddy reload')));
    assert.equal(r.state('failed_image'), 'img@sha256:cccc');

    const again = run(env, 'img@sha256:cccc', 'unhealthy');
    assert.equal(again.status, 0);
    assert.match(again.out, /already failed health check/);
    assert.deepEqual(
      again.calls.filter((c) => c.startsWith('compose')),
      [],
      'не перезапускає зламаний образ у циклі',
    );
  });
});
