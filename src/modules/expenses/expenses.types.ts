import type { ExpenseId, GroupId, Money, UserId } from '../shared/index.ts';
import type { Share, SplitType } from './split.ts';

export interface Expense {
  readonly id: ExpenseId;
  readonly groupId: GroupId;
  readonly paidBy: UserId;
  readonly title: string;
  readonly amount: Money;
  readonly splitType: SplitType;
  readonly createdAt: Date;
  /** Σ splits.amount === amount */
  readonly splits: readonly Share[];
}

export interface NewExpense {
  readonly groupId: GroupId;
  readonly paidBy: UserId;
  readonly title: string;
  readonly amount: Money;
  readonly splitType: SplitType;
  readonly splits: readonly Share[];
}

export type DeleteExpenseResult = 'deleted' | 'not_found' | 'participant_left';
