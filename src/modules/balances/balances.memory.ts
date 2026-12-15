import type { ExpensesRepository } from '../expenses/index.ts';
import type { GroupsRepository } from '../groups/index.ts';
import type { SettlementsRepository } from '../settlements/index.ts';
import type { SignedMoney, UserId } from '../shared/index.ts';
import type { BalancesRepository } from './balances.repository.ts';

export interface MemoryBalancesDeps {
  readonly groups: Pick<GroupsRepository, 'listActiveMemberIds'>;
  readonly expenses: Pick<ExpensesRepository, 'listByGroup'>;
  readonly settlements: Pick<SettlementsRepository, 'listByGroup'>;
}

/** Етап 1: та сама формула, що й view `group_balances` (лише активні учасники). */
export const createMemoryBalancesRepository = (deps: MemoryBalancesDeps): BalancesRepository => ({
  async netByGroup(groupId) {
    const net = new Map<UserId, number>(
      (await deps.groups.listActiveMemberIds(groupId)).map((id) => [id, 0]),
    );
    const add = (userId: UserId, delta: number) => {
      if (net.has(userId)) net.set(userId, (net.get(userId) ?? 0) + delta);
    };
    for (const expense of await deps.expenses.listByGroup(groupId)) {
      add(expense.paidBy, expense.amount);
      for (const share of expense.splits) add(share.userId, -share.amount);
    }
    for (const s of await deps.settlements.listByGroup(groupId)) {
      add(s.fromUserId, s.amount);
      add(s.toUserId, -s.amount);
    }
    return [...net].map(([userId, value]) => ({ userId, net: value as SignedMoney }));
  },
});
