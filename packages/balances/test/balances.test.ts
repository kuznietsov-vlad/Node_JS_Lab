import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  type BalancesRepository,
  createBalancesService,
  type MemberBalance,
  type MembershipGuard,
  suggestTransfers,
} from '../src/index.ts';

/**
 * Бібліотека тестується лише через DI: фейкове сховище й перевірка членства. Ні бази, ні HTTP,
 * ні модулів застосунку — це і є доказ, що базовий модуль не знає про конкретні реалізації.
 */
type G = string & { readonly __g: true };
type U = string & { readonly __u: true };
const g = 'group-1' as G;
const u = (id: string) => id as U;

describe('createBalancesService (DI)', () => {
  const rows: MemberBalance<U>[] = [
    { userId: u('a'), net: 500 },
    { userId: u('b'), net: -500 },
  ];

  test('спершу перевіряє членство поточного користувача, потім читає сховище', async () => {
    const calls: string[] = [];
    const repository: BalancesRepository<G, U> = {
      netByGroup: async (groupId) => {
        calls.push(`repo:${groupId}`);
        return rows;
      },
    };
    const membership: MembershipGuard<G, U> = {
      requireActiveMember: async (groupId, userId) => {
        calls.push(`guard:${groupId}:${userId}`);
      },
    };
    const service = createBalancesService({ repository, membership, currentUser: () => u('a') });

    assert.deepEqual(await service.getBalances(g), rows);
    assert.deepEqual(calls, ['guard:group-1:a', 'repo:group-1']);
  });

  test('не учасник → помилка guard-а, сховище не викликається', async () => {
    let repoCalled = false;
    const service = createBalancesService<G, U>({
      repository: {
        netByGroup: async () => {
          repoCalled = true;
          return rows;
        },
      },
      membership: {
        requireActiveMember: async () => {
          throw new Error('not_a_member');
        },
      },
      currentUser: () => u('stranger'),
    });

    await assert.rejects(service.getBalances(g), /not_a_member/);
    assert.equal(repoCalled, false);
  });
});

describe('suggestTransfers', () => {
  test('найбільший боржник платить найбільшому кредиторові; Σ переказів = Σ боргів', () => {
    const transfers = suggestTransfers<U>([
      { userId: u('a'), net: 700 },
      { userId: u('b'), net: -400 },
      { userId: u('c'), net: -300 },
      { userId: u('d'), net: 0 },
    ]);
    assert.deepEqual(transfers, [
      { fromUserId: u('b'), toUserId: u('a'), amount: 400 },
      { fromUserId: u('c'), toUserId: u('a'), amount: 300 },
    ]);
  });

  test('рівні суми — детерміновано за userId', () => {
    const transfers = suggestTransfers<U>([
      { userId: u('y'), net: 100 },
      { userId: u('x'), net: 100 },
      { userId: u('q'), net: -100 },
      { userId: u('p'), net: -100 },
    ]);
    assert.deepEqual(
      transfers.map((t) => [t.fromUserId, t.toUserId]),
      [
        [u('p'), u('x')],
        [u('q'), u('y')],
      ],
    );
  });

  test('усі в нулі → переказів немає', () => {
    assert.deepEqual(suggestTransfers<U>([{ userId: u('a'), net: 0 }]), []);
  });

  test('не ціле число копійок → RangeError', () => {
    assert.throws(() => suggestTransfers<U>([{ userId: u('a'), net: 1.5 }]), RangeError);
  });
});
