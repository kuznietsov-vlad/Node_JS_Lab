import type { MemberBalance, Transfer } from './contract.ts';

const assertMinorUnits = (value: number, what: string): void => {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${what} must be a safe integer of minor units, got ${value}`);
  }
};

/**
 * Жадібний план переказів: найбільший боржник платить найбільшому кредиторові (Завдання 1).
 * Детермінований: за рівних сум порядок — за `userId`.
 * @throws RangeError, якщо net не ціле число мінорних одиниць
 */
export const suggestTransfers = <UserId extends string>(
  balances: readonly MemberBalance<UserId>[],
): Transfer<UserId>[] => {
  for (const b of balances) assertMinorUnits(b.net, `net of ${b.userId}`);

  const byUser = (a: { userId: UserId }, b: { userId: UserId }) => (a.userId < b.userId ? -1 : 1);
  const debtors = balances
    .filter((b) => b.net < 0)
    .map((b) => ({ userId: b.userId, left: -b.net }))
    .sort((a, b) => b.left - a.left || byUser(a, b));
  const creditors = balances
    .filter((b) => b.net > 0)
    .map((b) => ({ userId: b.userId, left: b.net }))
    .sort((a, b) => b.left - a.left || byUser(a, b));

  const transfers: Transfer<UserId>[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i] as { userId: UserId; left: number };
    const creditor = creditors[j] as { userId: UserId; left: number };
    const amount = Math.min(debtor.left, creditor.left);
    transfers.push({ fromUserId: debtor.userId, toUserId: creditor.userId, amount });
    debtor.left -= amount;
    creditor.left -= amount;
    if (debtor.left === 0) i += 1;
    if (creditor.left === 0) j += 1;
  }
  return transfers;
};
