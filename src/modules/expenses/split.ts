import {
  asObject,
  DomainError,
  type Money,
  money,
  requireUuid,
  type UserId,
} from '../shared/index.ts';

export type SplitType = 'equal' | 'exact' | 'percent' | 'shares';

export interface Share {
  readonly userId: UserId;
  readonly amount: Money;
}

const invalidInput = (message: string): never => {
  throw new DomainError('invalid_input', message);
};
const invalidAmount = (message: string): never => {
  throw new DomainError('invalid_amount', message);
};

const assertUnique = (ids: readonly UserId[]) => {
  // Повтор учасника — помилка клієнта, а не привід мовчки злити частки (Завдання 1).
  if (new Set(ids).size !== ids.length) invalidInput('participants must not contain duplicates');
};

/**
 * Поділ порівну (Завдання 1): залишок копійок — першим за userId, результат детермінований.
 */
export const splitEvenly = (amount: Money, participantIds: readonly UserId[]): Share[] => {
  if (participantIds.length === 0) invalidInput('at least one participant required');
  assertUnique(participantIds);
  const sorted = [...participantIds].sort();
  const base = Math.floor(amount / sorted.length);
  const remainder = amount - base * sorted.length;
  return sorted.map((userId, i) => ({ userId, amount: money(base + (i < remainder ? 1 : 0)) }));
};

/**
 * Метод найбільшого залишку (рішення студента Q3): кожному floor у копійках, решту копійок —
 * по +1 тим, у кого дробовий «хвіст» найбільший; нічия — тому, хто раніше в списку.
 */
export const largestRemainder = (
  amount: Money,
  weights: readonly { userId: UserId; weight: number }[],
): Share[] => {
  const total = weights.reduce((sum, w) => sum + w.weight, 0);
  const exact = weights.map((w, index) => {
    const value = (amount * w.weight) / total;
    const floor = Math.floor(value);
    return { userId: w.userId, index, floor, tail: value - floor };
  });
  let left = amount - exact.reduce((sum, e) => sum + e.floor, 0);
  const order = [...exact].sort((a, b) => b.tail - a.tail || a.index - b.index);
  const bonus = new Set<number>();
  for (const e of order) {
    if (left <= 0) break;
    bonus.add(e.index);
    left -= 1;
  }
  return exact.map((e) => ({
    userId: e.userId,
    amount: money(e.floor + (bonus.has(e.index) ? 1 : 0)),
  }));
};

const finiteNumber = (value: unknown, field: string): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? value
    : invalidInput(`"${field}" must be a number`);

/**
 * Перетворює вхід витрати на частки в копійках. Σ часток = amount гарантовано; нульові частки
 * дозволені (рішення студента Q2).
 */
export const computeShares = (
  amount: Money,
  splitType: SplitType,
  body: Record<string, unknown>,
): Share[] => {
  if (splitType === 'equal') {
    const participants = body.participants;
    if (!Array.isArray(participants) || participants.length === 0) {
      return invalidInput('"participants" must be a non-empty array');
    }
    return splitEvenly(
      amount,
      participants.map((p, i) =>
        requireUuid<UserId>({ [`participants[${i}]`]: p }, `participants[${i}]`),
      ),
    );
  }

  const raw = body.splits;
  if (!Array.isArray(raw) || raw.length === 0)
    return invalidInput('"splits" must be a non-empty array');
  if (raw.length > 100) return invalidInput('"splits" must have at most 100 items');
  const items = raw.map((item) => asObject(item));
  const ids = items.map((item) => requireUuid<UserId>(item, 'userId'));
  assertUnique(ids);

  if (splitType === 'exact') {
    const shares = items.map((item, i) => {
      const value = item.amount;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        return invalidAmount('"splits[].amount" must be a non-negative integer');
      }
      return { userId: ids[i] as UserId, amount: money(value) };
    });
    const sum = shares.reduce((s, x) => s + x.amount, 0);
    if (sum !== amount) invalidAmount(`sum of splits (${sum}) must equal amount (${amount})`);
    return shares;
  }

  if (splitType === 'percent') {
    const percents = items.map((item) => finiteNumber(item.percent, 'splits[].percent'));
    if (percents.some((p) => p < 0)) invalidAmount('"percent" must be >= 0');
    const sum = percents.reduce((s, p) => s + p, 0);
    if (Math.abs(sum - 100) > 1e-9)
      invalidAmount(`sum of percents must be exactly 100, got ${sum}`);
    return largestRemainder(
      amount,
      percents.map((weight, i) => ({ userId: ids[i] as UserId, weight })),
    );
  }

  // shares: усі ваги >= 0, сума > 0 (рішення студента Q3)
  const weights = items.map((item) => finiteNumber(item.weight, 'splits[].weight'));
  if (weights.some((w) => w < 0)) invalidAmount('"weight" must be >= 0');
  if (weights.reduce((s, w) => s + w, 0) <= 0) invalidAmount('sum of weights must be > 0');
  return largestRemainder(
    amount,
    weights.map((weight, i) => ({ userId: ids[i] as UserId, weight })),
  );
};

export const isSplitType = (value: unknown): value is SplitType =>
  value === 'equal' || value === 'exact' || value === 'percent' || value === 'shares';
