import { DomainError, type DomainErrorCode } from '../modules/shared/index.ts';
import type { ErrorMapper } from '../platform/http/router.ts';

/** Таблиця зі spec, «Правила валідації і відповіді API»: стандартна семантика HTTP. */
const STATUS: Readonly<Record<DomainErrorCode, number>> = {
  invalid_input: 400,
  invalid_amount: 400,
  not_a_member: 403,
  forbidden: 403,
  not_found: 404,
  non_zero_balance: 409,
};

export const mapDomainError: ErrorMapper = (error) =>
  error instanceof DomainError
    ? { status: STATUS[error.code], body: { error: error.code, message: error.message } }
    : undefined;
