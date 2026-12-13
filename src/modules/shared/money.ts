import { DomainError } from './errors.ts';

/** Сума в мінорних одиницях валюти групи (копійки). Лише ціле число ≥ 0. */
export type Money = number & { readonly __brand: 'Money' };

export const money = (minorUnits: number): Money => {
  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    throw new RangeError(`Money must be a non-negative safe integer, got ${minorUnits}`);
  }
  return minorUnits as Money;
};

/** Знакова різниця для балансів: додатне — учасникові винні, від'ємне — винен він. */
export type SignedMoney = number & { readonly __brand: 'SignedMoney' };

/** Сума витрати чи переказу: строго > 0 (spec, «Правила валідації»). */
export const assertPositive = (amount: Money): void => {
  if (amount <= 0) throw new DomainError('invalid_amount', 'amount must be greater than zero');
};
