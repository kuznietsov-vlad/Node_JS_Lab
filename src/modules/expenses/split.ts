import { assertPositive, DomainError, type Money, money, type UserId } from '../shared/index.ts';

/**
 * Поділ порівну в копійках (сценарій 1): залишок отримують перші за userId,
 * тож результат детермінований і Σ частин === amount.
 * Повтор учасника — помилка клієнта, а не привід мовчки злити частки (spec, «Правила валідації»).
 */
export const splitEvenly = (
  amount: Money,
  participantIds: readonly UserId[],
): ReadonlyMap<UserId, Money> => {
  assertPositive(amount);
  if (participantIds.length === 0) {
    throw new DomainError('invalid_input', 'at least one participant required');
  }
  const sorted = [...participantIds].sort();
  if (new Set(sorted).size !== sorted.length) {
    throw new DomainError('invalid_input', 'participantIds must not contain duplicates');
  }
  const base = Math.floor(amount / sorted.length);
  const remainder = amount - base * sorted.length;
  return new Map(sorted.map((id, i) => [id, money(base + (i < remainder ? 1 : 0))]));
};
