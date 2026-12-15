import { currentUserId } from '../../platform/context.ts';
import type { GroupsService } from '../groups/index.ts';
import { type GroupId, type Money, money, type UserId } from '../shared/index.ts';
import type { BalancesRepository, MemberBalance } from './balances.repository.ts';

export interface Transfer {
  readonly fromUserId: UserId;
  readonly toUserId: UserId;
  readonly amount: Money;
}

export interface BalancesService {
  /** S5. @throws DomainError('not_found' | 'not_a_member') */
  getBalances(groupId: GroupId): Promise<readonly MemberBalance[]>;
}

export interface BalancesDeps {
  readonly repository: BalancesRepository;
  readonly groups: Pick<GroupsService, 'requireActiveMember'>;
}

/** Жадібний план переказів: найбільший боржник платить найбільшому кредитору (Завдання 1). */
export const suggestTransfers = (balances: readonly MemberBalance[]): Transfer[] => {
  const byUser = (a: { userId: UserId }, b: { userId: UserId }) => (a.userId < b.userId ? -1 : 1);
  const debtors = balances
    .filter((b) => b.net < 0)
    .map((b) => ({ userId: b.userId, left: -b.net }))
    .sort((a, b) => b.left - a.left || byUser(a, b));
  const creditors = balances
    .filter((b) => b.net > 0)
    .map((b) => ({ userId: b.userId, left: b.net as number }))
    .sort((a, b) => b.left - a.left || byUser(a, b));
  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i] as { userId: UserId; left: number };
    const creditor = creditors[j] as { userId: UserId; left: number };
    const amount = Math.min(debtor.left, creditor.left);
    transfers.push({ fromUserId: debtor.userId, toUserId: creditor.userId, amount: money(amount) });
    debtor.left -= amount;
    creditor.left -= amount;
    if (debtor.left === 0) i += 1;
    if (creditor.left === 0) j += 1;
  }
  return transfers;
};

export const createBalancesService = ({ repository, groups }: BalancesDeps): BalancesService => ({
  async getBalances(groupId) {
    await groups.requireActiveMember(groupId, currentUserId() as UserId);
    return repository.netByGroup(groupId);
  },
});
