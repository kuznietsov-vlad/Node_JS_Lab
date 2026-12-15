import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createApp } from '../../src/app/server.ts';
import { splitEvenly } from '../../src/modules/expenses/index.ts';
import { validateSettlement } from '../../src/modules/settlements/index.ts';
import {
  DomainError,
  type DomainErrorCode,
  type GroupId,
  money,
  requireAmount,
  type UserId,
} from '../../src/modules/shared/index.ts';

const u = (id: string) => id as UserId;
const g = 'g1' as GroupId;
const domainError = (code: DomainErrorCode) => (e: unknown) =>
  e instanceof DomainError && e.code === code;

test('рішення 1: повтор учасника у витраті → invalid_input', () => {
  assert.throws(
    () => splitEvenly(money(900), [u('a'), u('b'), u('a')]),
    domainError('invalid_input'),
  );
});

test('рішення 2: переказ самому собі → invalid_input', () => {
  assert.throws(
    () =>
      validateSettlement({ groupId: g, fromUserId: u('a'), toUserId: u('a'), amount: money(100) }),
    domainError('invalid_input'),
  );
});

test('рішення 3: нульова сума витрати чи переказу → invalid_amount', () => {
  assert.throws(() => requireAmount({ amount: 0 }, 'amount'), domainError('invalid_amount'));
  assert.throws(
    () =>
      validateSettlement({ groupId: g, fromUserId: u('a'), toUserId: u('b'), amount: money(0) }),
    domainError('invalid_amount'),
  );
});

test('рішення 4: помилки домену → стандартні HTTP-коди, решта → 500', async () => {
  const cases: [string, number][] = [
    ['invalid_input', 400],
    ['invalid_amount', 400],
    ['not_a_member', 403],
    ['forbidden', 403],
    ['not_found', 404],
    ['non_zero_balance', 409],
  ];
  const app = createApp({
    version: 'test',
    routes: [
      ...cases.map(([code]) => ({
        method: 'GET' as const,
        path: `/fail/${code}`,
        public: true,
        handler: () => {
          throw new DomainError(code as DomainErrorCode, code);
        },
      })),
      {
        method: 'GET' as const,
        path: '/fail/unexpected',
        public: true,
        handler: () => {
          throw new Error('boom');
        },
      },
    ],
  });
  await new Promise<void>((resolve) => app.listen(0, resolve));
  const base = `http://localhost:${(app.address() as AddressInfo).port}`;
  try {
    for (const [code, status] of cases) {
      const res = await fetch(`${base}/fail/${code}`);
      assert.equal(res.status, status, code);
      assert.equal(((await res.json()) as { error: string }).error, code);
    }
    assert.equal((await fetch(`${base}/fail/unexpected`)).status, 500);
  } finally {
    app.close();
  }
});
