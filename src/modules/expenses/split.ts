import { type Money, money, type UserId } from '../shared/index.ts';

/**
 * Поділ порівну в копійках (сценарій 1): залишок отримують перші за userId,
 * тож результат детермінований і Σ частин === amount.
 */
export const splitEvenly = (
  amount: Money,
  participantIds: readonly UserId[],
): ReadonlyMap<UserId, Money> => {
  if (participantIds.length === 0) throw new RangeError('at least one participant required');
  const sorted = [...new Set(participantIds)].sort();
  const base = Math.floor(amount / sorted.length);
  const remainder = amount - base * sorted.length;
  return new Map(sorted.map((id, i) => [id, money(base + (i < remainder ? 1 : 0))]));
};
