export type DomainErrorCode =
  | 'not_found'
  | 'not_a_member'
  | 'forbidden'
  | 'invalid_input'
  | 'invalid_amount'
  | 'non_zero_balance';

/** Очікувана помилка предметної області; HTTP-шар перекладає код у статус. */
export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}
