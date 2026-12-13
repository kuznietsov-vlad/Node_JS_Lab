import type { ExpenseId, GroupId, Money, UserId } from '../shared/index.ts';

export interface Share {
  readonly expenseId: ExpenseId;
  readonly userId: UserId;
  readonly amount: Money;
}

export interface Expense {
  readonly id: ExpenseId;
  readonly groupId: GroupId;
  readonly payerId: UserId;
  readonly amount: Money;
  readonly description: string;
  readonly createdBy: UserId;
  readonly createdAt: Date;
  /** Σ shares.amount === amount — інваріант, перевіряється при створенні */
  readonly shares: readonly Share[];
}

/** Сценарій 1: поділ порівну між participantIds. */
export interface AddExpense {
  readonly groupId: GroupId;
  readonly payerId: UserId;
  readonly amount: Money;
  readonly description: string;
  readonly participantIds: readonly UserId[];
  readonly actorId: UserId;
}
