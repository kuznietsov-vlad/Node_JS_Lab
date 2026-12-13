import type { GroupsService } from '../groups/index.ts';
import type { ExpenseId, GroupId, UserId } from '../shared/index.ts';
import type { AddExpense, Expense } from './expenses.types.ts';

export interface ExpensesService {
  /** @throws DomainError('not_a_member' | 'invalid_amount') */
  add(input: AddExpense): Promise<Expense>;
  /** Сценарій 5: лише автор або платник. @throws DomainError('forbidden' | 'not_found') */
  remove(id: ExpenseId, actorId: UserId): Promise<void>;
  listByGroup(groupId: GroupId): Promise<readonly Expense[]>;
}

export interface ExpensesDeps {
  readonly groups: Pick<GroupsService, 'isActiveMember'>;
}
