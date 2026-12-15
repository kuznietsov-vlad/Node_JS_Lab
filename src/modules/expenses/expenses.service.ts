import { currentUserId } from '../../platform/context.ts';
import { logger } from '../../platform/logger.ts';
import type { GroupsService } from '../groups/index.ts';
import {
  asObject,
  DomainError,
  type ExpenseId,
  type GroupId,
  type IdempotencyRequest,
  requireAmount,
  requireString,
  requireUuid,
  type UserId,
} from '../shared/index.ts';
import type { ExpensesRepository } from './expenses.repository.ts';
import type { Expense } from './expenses.types.ts';
import { computeShares, isSplitType } from './split.ts';

export interface ExpensesService {
  /** S4. @throws DomainError('invalid_input' | 'invalid_amount' | 'not_found' | 'not_a_member' | 'idempotency_conflict') */
  create(groupId: GroupId, body: unknown, idempotency?: IdempotencyRequest): Promise<Expense>;
  /** S8. @throws DomainError('not_found' | 'forbidden' | 'participant_left') */
  delete(groupId: GroupId, expenseId: ExpenseId): Promise<void>;
  listByGroup(groupId: GroupId): Promise<readonly Expense[]>;
}

export interface ExpensesDeps {
  readonly repository: ExpensesRepository;
  readonly groups: Pick<GroupsService, 'get' | 'requireActiveMember' | 'listActiveMemberIds'>;
}

export const createExpensesService = ({ repository, groups }: ExpensesDeps): ExpensesService => ({
  async create(groupId, body, idempotency) {
    const input = asObject(body);
    const amount = requireAmount(input, 'amount');
    const splitType = input.splitType ?? 'equal';
    if (!isSplitType(splitType)) {
      throw new DomainError(
        'invalid_input',
        '"splitType" must be equal | exact | percent | shares',
      );
    }
    const paidBy = requireUuid<UserId>(input, 'paidBy');
    const title = requireString(input, 'title');
    const splits = computeShares(amount, splitType, input);

    const createdBy = currentUserId() as UserId;
    await groups.requireActiveMember(groupId, createdBy);
    // Одним запитом перевіряємо платника й усіх учасників — без N+1.
    const active = new Set(await groups.listActiveMemberIds(groupId));
    const outsider = [paidBy, ...splits.map((s) => s.userId)].find((id) => !active.has(id));
    if (outsider) {
      throw new DomainError(
        'not_a_member',
        `user ${outsider} is not an active member of the group`,
      );
    }

    const expense = await repository.create(
      { groupId, createdBy, paidBy, title, amount, splitType, splits },
      idempotency,
    );
    logger.info('expenses.created', { expenseId: expense.id, amount, splitType });
    return expense;
  },

  async delete(groupId, expenseId) {
    await groups.get(groupId);
    const actor = currentUserId() as UserId;
    const result = await repository.delete(groupId, expenseId, (paidBy, groupCreatedBy) => {
      // Рішення студента Q7: лише платник або творець групи.
      if (actor !== paidBy && actor !== groupCreatedBy) {
        throw new DomainError('forbidden', 'only the payer or the group creator can delete');
      }
    });
    if (result === 'not_found') throw new DomainError('not_found', 'expense not found');
    if (result === 'participant_left') {
      throw new DomainError('participant_left', 'a participant of this expense has left the group');
    }
    logger.info('expenses.deleted', { expenseId });
  },

  listByGroup: (groupId) => repository.listByGroup(groupId),
});
