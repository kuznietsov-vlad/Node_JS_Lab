import type { ExpenseId, GroupId, Money, UserId } from '../shared/index.ts';
import type { Share, SplitType } from './split.ts';

export interface Expense {
  readonly id: ExpenseId;
  readonly groupId: GroupId;
  readonly paidBy: UserId;
  readonly title: string;
  readonly amount: Money;
  readonly splitType: SplitType;
  /** хто створив; null — витрата до міграції 004, ще не заповнена backfill-ом */
  readonly createdBy: UserId | null;
  readonly createdAt: Date;
  /** Σ splits.amount === amount */
  readonly splits: readonly Share[];
}

export interface NewExpense {
  readonly groupId: GroupId;
  readonly createdBy: UserId;
  readonly paidBy: UserId;
  readonly title: string;
  readonly amount: Money;
  readonly splitType: SplitType;
  readonly splits: readonly Share[];
}

export type DeleteExpenseResult = 'deleted' | 'not_found' | 'participant_left';
