export type DomainErrorCode =
  | 'invalid_input'
  | 'invalid_amount'
  | 'unauthenticated'
  | 'not_a_member'
  | 'forbidden'
  | 'not_found'
  | 'email_taken'
  | 'already_member'
  | 'non_zero_balance'
  | 'participant_left'
  | 'idempotency_conflict'
  | 'conflict'
  | 'db_unavailable';

/** Очікувана помилка предметної області; глобальний обробник перекладає код у статус. */
export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}
