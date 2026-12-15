import assert from 'node:assert/strict';
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import postgres from 'postgres';

/**
 * E2E (рішення студента): зібраний сервер `dist/cli.js start` — окремий процес на PostgreSQL,
 * той самий механізм старту, що в образі: міграції структури, потім сервер;
 * тест — звичайний HTTP-клієнт без доступу до коду застосунку. Потрібен TEST_DATABASE_URL.
 */
const adminUrl = process.env.TEST_DATABASE_URL;
const root = join(import.meta.dirname, '..', '..');

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

interface Server {
  process: ChildProcess;
  base: string;
  logs: Record<string, unknown>[];
  exited: Promise<number | null>;
}

const startServer = async (databaseUrl: string): Promise<Server> => {
  const port = await freePort();
  const child = spawn(process.execPath, [join(root, 'dist', 'cli.js'), 'start'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: databaseUrl,
      PORT: String(port),
      LOG_LEVEL: 'debug',
      GIT_SHA: 'e2e-sha',
      SHUTDOWN_DELAY_MS: '1500',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs: Record<string, unknown>[] = [];
  const exited = new Promise<number | null>((resolve) =>
    child.once('exit', (code) => resolve(code)),
  );
  let buffer = '';
  const ready = new Promise<void>((resolve, reject) => {
    child.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        const line = JSON.parse(buffer.slice(0, i)) as Record<string, unknown>;
        buffer = buffer.slice(i + 1);
        logs.push(line);
        if (line.msg === 'server.listening') resolve();
      }
    });
    void exited.then((code) => reject(new Error(`server exited early with ${code}`)));
  });
  await ready;
  return { process: child, base: `http://localhost:${port}`, logs, exited };
};

if (!adminUrl) {
  test('E2E: пропущено — TEST_DATABASE_URL не задано', { skip: true }, () => {});
} else {
  const dbName = `dilymo_e2e_${process.pid}_${Date.now()}`;
  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;
  const databaseUrl = url.toString();
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  let server: Server;

  before(async () => {
    const build = spawnSync('npm', ['run', '--silent', 'build'], { cwd: root, encoding: 'utf8' });
    assert.equal(build.status, 0, build.stderr);
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    server = await startServer(databaseUrl);
  });

  after(async () => {
    if (server && server.process.exitCode === null) server.process.kill('SIGKILL');
    await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  });

  const call = async (
    method: string,
    path: string,
    opts: { user?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) => {
    const res = await fetch(`${server.base}${path}`, {
      method,
      headers: { ...(opts.user ? { 'x-user-id': opts.user } : {}), ...opts.headers },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    return {
      status: res.status,
      body: (text ? JSON.parse(text) : {}) as Record<string, unknown> & { id: string },
    };
  };

  describe('E2E: зібраний сервер на PostgreSQL', () => {
    test('повний шлях: поїздка трьох друзів від створення групи до виходу', async () => {
      assert.equal((await call('GET', '/health')).status, 200);
      assert.equal(
        (await call('GET', '/ready')).status,
        200,
        'міграції накатив сам старт контейнера',
      );
      assert.ok(
        server.logs.some(
          (l) => l.msg === 'migrate.structure.applied' && l.file === '004_expenses_created_by.sql',
        ),
      );
      assert.deepEqual((await call('GET', '/version')).body, { version: 'e2e-sha' });

      const stamp = Date.now();
      const [olia, petro, ira] = (await Promise.all(
        ['olia', 'petro', 'ira'].map(
          async (name) =>
            (
              await call('POST', '/users', { body: { email: `${name}.${stamp}@e2e.io`, name } })
            ).body.id,
        ),
      )) as [string, string, string];
      const trip = (
        await call('POST', '/groups', { user: olia, body: { name: 'Карпати', currency: 'UAH' } })
      ).body.id;
      for (const member of [petro, ira]) {
        assert.equal(
          (await call('POST', `/groups/${trip}/members`, { user: olia, body: { userId: member } }))
            .status,
          201,
        );
      }

      // Оля платить за житло 3000 грн порівну; Петро — за бензин 1500 грн за вагами 1:1:2.
      assert.equal(
        (
          await call('POST', `/groups/${trip}/expenses`, {
            user: olia,
            body: {
              paidBy: olia,
              title: 'Житло',
              amount: 300000,
              participants: [olia, petro, ira],
            },
          })
        ).status,
        201,
      );
      const fuel = {
        paidBy: petro,
        title: 'Бензин',
        amount: 150000,
        splitType: 'shares',
        splits: [
          { userId: olia, weight: 1 },
          { userId: petro, weight: 1 },
          { userId: ira, weight: 2 },
        ],
      };
      const first = await call('POST', `/groups/${trip}/expenses`, {
        user: petro,
        body: fuel,
        headers: { 'idempotency-key': 'fuel-1' },
      });
      const retry = await call('POST', `/groups/${trip}/expenses`, {
        user: petro,
        body: fuel,
        headers: { 'idempotency-key': 'fuel-1' },
      });
      assert.equal(
        retry.body.id,
        first.body.id,
        'повтор із тим самим ключем не створює другу витрату',
      );
      assert.equal(
        first.body.createdBy,
        petro,
        'нова версія записує автора витрати (міграція 004)',
      );

      // Житло: по 1000 грн; бензин 1:1:2 → 375 / 375 / 750 грн.
      const balances = (await call('GET', `/groups/${trip}/balances`, { user: ira }))
        .body as unknown as {
        balances: { userId: string; net: number }[];
        transfers: { fromUserId: string; toUserId: string; amount: number }[];
      };
      const net = Object.fromEntries(balances.balances.map((b) => [b.userId, b.net]));
      assert.deepEqual(net, { [olia]: 162500, [petro]: 12500, [ira]: -175000 });

      assert.equal(
        (await call('POST', `/groups/${trip}/leave`, { user: petro, body: {} })).status,
        409,
        'Петро ще має отримати 125 грн',
      );

      // Іра закриває борг за планом переказів — баланси нульові.
      assert.deepEqual(balances.transfers, [
        { fromUserId: ira, toUserId: olia, amount: 162500 },
        { fromUserId: ira, toUserId: petro, amount: 12500 },
      ]);
      for (const t of balances.transfers) {
        assert.equal(
          (await call('POST', `/groups/${trip}/settlements`, { user: t.fromUserId, body: t }))
            .status,
          201,
        );
      }
      const final = (await call('GET', `/groups/${trip}/balances`, { user: olia }))
        .body as unknown as { balances: { net: number }[] };
      assert.ok(
        final.balances.every((b) => b.net === 0),
        'після переказів за планом усі на нулі',
      );
      assert.equal((await call('POST', `/groups/${trip}/leave`, { user: ira })).status, 204);
    });

    test('логи процесу: кожен рядок запиту, включно з SQL, має його business-process ID', async () => {
      await call('GET', `/groups/${crypto.randomUUID()}/balances`, {
        user: crypto.randomUUID(),
        headers: { 'x-request-id': 'e2e-trace' },
      });
      await new Promise((r) => setTimeout(r, 100));
      const trace = server.logs.filter((l) => l.bp === 'e2e-trace').map((l) => l.msg);
      assert.ok(
        trace.includes('http.request') &&
          trace.includes('db.query') &&
          trace.includes('http.response'),
        trace.join(),
      );
      assert.deepEqual(
        server.logs.filter((l) => typeof l.bp !== 'string'),
        [],
      );
    });

    test('SIGTERM → /ready одразу 503, запити ще обслуговуються, потім вихід з кодом 0', async () => {
      server.process.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 200));
      const ready = await fetch(`${server.base}/ready`);
      assert.equal(ready.status, 503);
      assert.deepEqual(await ready.json(), { status: 'draining' });
      assert.equal(
        (await fetch(`${server.base}/health`)).status,
        200,
        'у вікні дренажу сервер ще відповідає',
      );
      assert.equal(await server.exited, 0);
      assert.ok(server.logs.some((l) => l.msg === 'server.shutdown'));
    });

    test('production-образ без GIT_SHA не стартує', () => {
      const run = spawnSync(process.execPath, [join(root, 'dist', 'cli.js'), 'start'], {
        env: {
          ...process.env,
          NODE_ENV: 'production',
          GIT_SHA: '',
          DATABASE_URL: databaseUrl,
          PORT: '0',
          LOG_LEVEL: 'info',
        },
        encoding: 'utf8',
        timeout: 15_000,
      });
      assert.equal(run.status, 1);
      assert.match(run.stdout, /GIT_SHA is not set/);
    });

    test('без БД на старті процес падає одразу з кодом 1', async () => {
      const dead = new URL(databaseUrl);
      dead.port = '1';
      const started = Date.now();
      const run = spawnSync(process.execPath, [join(root, 'dist', 'cli.js'), 'start'], {
        env: { ...process.env, DATABASE_URL: dead.toString(), PORT: '0', LOG_LEVEL: 'info' },
        encoding: 'utf8',
        timeout: 15_000,
      });
      assert.equal(run.status, 1);
      assert.match(run.stdout, /cli\.start_failed/);
      assert.ok(Date.now() - started < 10_000);
    });
  });
}
