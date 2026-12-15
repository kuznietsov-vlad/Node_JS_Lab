import type { GroupsRepository } from '../groups/index.ts';
import { createMemoryIdempotency, type ExpenseId, type GroupId, newId } from '../shared/index.ts';
import type { ExpensesRepository } from './expenses.repository.ts';
import type { Expense } from './expenses.types.ts';

export interface MemoryExpensesDeps {
  readonly groups: Pick<GroupsRepository, 'findById' | 'isActiveMember'>;
}

/** Етап 1: статичні дані в пам'яті. Операції без await між перевіркою й записом — атомарні. */
export const createMemoryExpensesRepository = ({
  groups,
}: MemoryExpensesDeps): ExpensesRepository => {
  const expenses = new Map<ExpenseId, Expense>();
  const idempotent = createMemoryIdempotency();

  return {
    async create(input, idempotency) {
      const { result } = await idempotent(idempotency, async () => {
        const expense: Expense = { id: newId<'Expense'>(), ...input, createdAt: new Date() };
        expenses.set(expense.id, expense);
        return expense;
      });
      return { ...result, createdAt: new Date(result.createdAt) };
    },

    async delete(groupId, expenseId, authorize) {
      const expense = expenses.get(expenseId);
      if (!expense || expense.groupId !== groupId) return 'not_found';
      const group = await groups.findById(groupId);
      if (!group) return 'not_found';
      authorize(expense.paidBy, group.createdBy);
      for (const share of expense.splits) {
        if (!(await groups.isActiveMember(groupId, share.userId))) return 'participant_left';
      }
      expenses.delete(expenseId);
      return 'deleted';
    },

    async listByGroup(groupId: GroupId) {
      return [...expenses.values()].filter((e) => e.groupId === groupId);
    },
  };
};
