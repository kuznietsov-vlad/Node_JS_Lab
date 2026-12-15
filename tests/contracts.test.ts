import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balanceExitPolicy } from '../src/app/exit-policy.ts';
import type { MemberBalance } from '../src/modules/balances/index.ts';
import { splitEvenly } from '../src/modules/expenses/index.ts';
import { type GroupId, money, type SignedMoney, type UserId } from '../src/modules/shared/index.ts';

const u = (id: string) => id as UserId;
const g = 'g1' as GroupId;

test('splitEvenly: Σ часток = сума, залишок — першим за userId (сценарій 1)', () => {
  const shares = splitEvenly(money(1000), [u('c'), u('a'), u('b')]);
  assert.deepEqual(
    [...shares],
    [
      [u('a'), 334],
      [u('b'), 333],
      [u('c'), 333],
    ],
  );
  assert.equal(
    [...shares.values()].reduce((sum, x) => sum + x, 0),
    1000,
  );
});

test('balanceExitPolicy: вийти можна лише з net = 0 (сценарій 4)', async () => {
  const balances: MemberBalance[] = [
    { userId: u('a'), net: 0 as SignedMoney },
    { userId: u('b'), net: -500 as SignedMoney },
  ];
  const policy = balanceExitPolicy({ getBalances: async () => balances });
  assert.equal(await policy.canLeave(g, u('a')), true);
  assert.equal(await policy.canLeave(g, u('b')), false);
});

test("рев'ю 4.4: не-учасник групи не може «вийти» з неї", async () => {
  const policy = balanceExitPolicy({
    getBalances: async () => [{ userId: u('a'), net: 0 as SignedMoney }],
  });
  assert.equal(await policy.canLeave(g, u('stranger')), false);
});
