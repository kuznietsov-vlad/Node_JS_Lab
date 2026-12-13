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
