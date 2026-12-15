import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createApp } from '../../src/app/server.ts';
import { configureLogger } from '../../src/platform/logger.ts';

test('кожен рядок логу запиту містить його business-process ID (Q8)', async () => {
  const lines: Record<string, unknown>[] = [];
  configureLogger({ level: 'debug', sink: (line) => lines.push(JSON.parse(line)) });
  const app = createApp({
    version: 'test',
    routes: [
      {
        method: 'GET',
        path: '/boom',
        public: true,
        handler: () => {
          throw new Error('unexpected');
        },
      },
    ],
  });
  await new Promise<void>((resolve) => app.listen(0, resolve));
  const base = `http://localhost:${(app.address() as AddressInfo).port}`;
  try {
    const user = await fetch(`${base}/users`, {
      method: 'POST',
      headers: { 'x-request-id': 'bp-create-user' },
      body: JSON.stringify({ email: `log.${Date.now()}@test.io`, name: 'Log' }),
    });
    assert.equal(user.status, 201);
    const { id } = (await user.json()) as { id: string };
    const group = await fetch(`${base}/groups`, {
      method: 'POST',
      headers: { 'x-request-id': 'bp-create-group', 'x-user-id': id },
      body: JSON.stringify({ name: 'G' }),
    });
    assert.equal(group.status, 201);
    const boom = await fetch(`${base}/boom`);
    assert.equal(boom.status, 500);
    const generated = boom.headers.get('x-request-id');

    for (const bp of ['bp-create-user', 'bp-create-group', generated]) {
      const own = lines.filter((l) => l.bp === bp);
      assert.ok(own.length >= 2, `є рядки для ${bp}`);
    }
    assert.ok(
      lines.some((l) => l.bp === 'bp-create-group' && l.msg === 'groups.created'),
      'бізнес-подія з сервісу несе ID без передачі параметром',
    );
    assert.ok(lines.some((l) => l.bp === generated && l.msg === 'http.unhandled_error'));
    assert.deepEqual(
      lines.filter((l) => typeof l.bp !== 'string' || l.bp === 'system'),
      [],
      'жодного рядка без ID',
    );
  } finally {
    configureLogger({ level: 'silent' });
    app.close();
  }
});
