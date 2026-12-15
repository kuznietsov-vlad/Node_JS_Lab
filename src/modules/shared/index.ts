export { DomainError, type DomainErrorCode } from './errors.ts';
export {
  type ExpenseId,
  type GroupId,
  type Id,
  newId,
  type SettlementId,
  type UserId,
} from './ids.ts';
export { assertPositive, type Money, money, type SignedMoney } from './money.ts';
export {
  asObject,
  isUuid,
  optionalString,
  requireAmount,
  requireArray,
  requireString,
  requireUuid,
} from './validation.ts';

/** Ідемпотентність POST (рішення студента Q4): scope — користувач і фактичний шлях. */
export interface IdempotencyRequest {
  readonly scope: string;
  readonly key: string;
  /** SHA-256 тіла запиту */
  readonly requestHash: string;
}
export { createMemoryIdempotency } from './idempotency.memory.ts';
