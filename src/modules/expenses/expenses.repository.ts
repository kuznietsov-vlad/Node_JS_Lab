import { type Db, idempotent } from '../../platform/db/index.ts';
import { assertActiveMembers } from '../groups/index.ts';
import {
  DomainError,
  type ExpenseId,
  type GroupId,
  type IdempotencyRequest,
  type Money,
  type UserId,
} from '../shared/index.ts';
import type { Share, SplitType } from './split.ts';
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

interface ExpenseRow {
  id: ExpenseId;
  group_id: GroupId;
  paid_by: UserId;
  title: string;
  amount: Money;
  split_type: SplitType;
  created_by: UserId | null;
  created_at: Date;
}

const toExpense = (row: ExpenseRow, splits: readonly Share[]): Expense => ({
  id: row.id,
  groupId: row.group_id,
  paidBy: row.paid_by,
  title: row.title,
  amount: row.amount,
  splitType: row.split_type,
  createdBy: row.created_by,
  createdAt: row.created_at,
  splits,
});

/** Етап 2: PostgreSQL. */
export const createPgExpensesRepository = (db: Db): ExpensesRepository => ({
  create: (input, idempotency) =>
    db.transaction(async () => {
      await db.sql`SELECT id FROM groups WHERE id = ${input.groupId} FOR UPDATE`; // Q6
      const outcome = await idempotent(db, idempotency, async () => {
        await assertActiveMembers(db, input.groupId, [
          input.paidBy,
          ...input.splits.map((x) => x.userId),
        ]);
        const [row] = await db.sql<ExpenseRow>`
          INSERT INTO expenses (group_id, paid_by, title, amount, split_type, created_by)
          VALUES (${input.groupId}, ${input.paidBy}, ${input.title}, ${input.amount}, ${input.splitType}, ${input.createdBy})
          RETURNING id, group_id, paid_by, title, amount, split_type, created_by, created_at`;
        const expense = row as ExpenseRow;
        // Усі частки одним запитом — без N+1; Σ часток перевірить відкладений тригер на COMMIT.
        await db.sql`
          INSERT INTO expense_splits (expense_id, user_id, amount)
          SELECT ${expense.id}, unnest(${input.splits.map((x) => x.userId)}::uuid[]),
                 unnest(${input.splits.map((x) => x.amount)}::bigint[])`;
        return toExpense(expense, input.splits);
      });
      if (outcome.kind === 'conflict') {
        throw new DomainError('idempotency_conflict', 'Idempotency-Key reused with another body');
      }
      return outcome.result;
    }),

  delete: (groupId, expenseId, authorize) =>
    db.transaction(async () => {
      const [group] = await db.sql<{ created_by: UserId }>`
        SELECT created_by FROM groups WHERE id = ${groupId} FOR UPDATE`; // Q7 під блокуванням групи
      if (!group) return 'not_found';
      const [expense] = await db.sql<{ paid_by: UserId }>`
        SELECT paid_by FROM expenses WHERE id = ${expenseId} AND group_id = ${groupId}`;
      if (!expense) return 'not_found';
      authorize(expense.paid_by, group.created_by);
      const left = await db.sql`
        SELECT 1 FROM expense_splits es
        JOIN group_members gm ON gm.group_id = ${groupId} AND gm.user_id = es.user_id
        WHERE es.expense_id = ${expenseId} AND gm.left_at IS NOT NULL
        LIMIT 1`;
      if (left.length > 0) return 'participant_left';
      await db.sql`DELETE FROM expenses WHERE id = ${expenseId}`; // частки — каскадом
      return 'deleted';
    }),

  async listByGroup(groupId) {
    // Два запити на всю групу (витрати + усі їхні частки), а не запит на кожну витрату.
    const rows = await db.sql<ExpenseRow>`
      SELECT id, group_id, paid_by, title, amount, split_type, created_by, created_at
      FROM expenses WHERE group_id = ${groupId} ORDER BY created_at, id`;
    const splits = await db.sql<{ expense_id: ExpenseId; user_id: UserId; amount: Money }>`
      SELECT es.expense_id, es.user_id, es.amount
      FROM expense_splits es JOIN expenses e ON e.id = es.expense_id
      WHERE e.group_id = ${groupId}`;
    const byExpense = new Map<ExpenseId, Share[]>();
    for (const s of splits) {
      byExpense.set(s.expense_id, [
        ...(byExpense.get(s.expense_id) ?? []),
        { userId: s.user_id, amount: s.amount },
      ]);
    }
    return rows.map((row) => toExpense(row, byExpense.get(row.id) ?? []));
  },
});
