import type { ExpenseId, GroupId, IdempotencyRequest, UserId } from '../shared/index.ts';
import type { DeleteExpenseResult, Expense, NewExpense } from './expenses.types.ts';

/** Доступ до витрат. SQL і транзакції — лише в реалізаціях цього інтерфейсу. */
export interface ExpensesRepository {
  /**
   * S4 в одній транзакції під блокуванням групи (Q6): ключ ідемпотентності (Q4), витрата,
   * усі частки одним запитом. Дубль ключа з тим самим тілом → збережений результат.
   * @throws DomainError('idempotency_conflict')
   */
  create(input: NewExpense, idempotency?: IdempotencyRequest): Promise<Expense>;
  /**
   * S8 під блокуванням групи (Q7). `authorize(paidBy, groupCreatedBy)` кидає помилку, якщо
   * видаляти не можна.
   */
  delete(
    groupId: GroupId,
    expenseId: ExpenseId,
    authorize: (paidBy: UserId, groupCreatedBy: UserId) => void,
  ): Promise<DeleteExpenseResult>;
  /** Для балансів у пам'яті (етап 1); у PostgreSQL баланс рахує view. */
  listByGroup(groupId: GroupId): Promise<readonly Expense[]>;
}
