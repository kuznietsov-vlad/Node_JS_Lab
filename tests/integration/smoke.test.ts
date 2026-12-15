import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createApp } from '../../src/app/server.ts';

const app = createApp({ version: 'test-sha' });
let baseUrl = '';

before(async () => {
  await new Promise<void>((resolve) => app.listen(0, resolve));
  baseUrl = `http://localhost:${(app.address() as AddressInfo).port}`;
});

after(() => {
  app.close();
});

test('GET /health відповідає 200', async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('GET /version повертає SHA', async () => {
  const res = await fetch(`${baseUrl}/version`);
  assert.deepEqual(await res.json(), { version: 'test-sha' });
});

test('невідомий маршрут → 404', async () => {
  const res = await fetch(`${baseUrl}/nope`);
  assert.equal(res.status, 404);
});
