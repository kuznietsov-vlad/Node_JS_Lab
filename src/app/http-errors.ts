import { DomainError, type DomainErrorCode } from '../modules/shared/index.ts';
import { DbUnavailableError, pgErrorCode } from '../platform/db/index.ts';
import type { ErrorMapper } from '../platform/http/router.ts';

/** Таблиця зі spec, «Помилки й крайові випадки»: стандартна семантика HTTP (рішення студента). */
const STATUS: Readonly<Record<DomainErrorCode, number>> = {
  invalid_input: 400,
  invalid_amount: 400,
  unauthenticated: 401,
  not_a_member: 403,
  forbidden: 403,
  not_found: 404,
  email_taken: 409,
  already_member: 409,
  non_zero_balance: 409,
  participant_left: 409,
  idempotency_conflict: 409,
  conflict: 409,
  db_unavailable: 503,
};

/** Обмеження БД, які пропустила перевірка сервісу через гонку, → 409 (spec). */
const RACE_CODES = new Set(['23505', '23503', '23514']);

export const mapDomainError: ErrorMapper = (error) => {
  if (error instanceof DbUnavailableError) {
    return {
      status: 503,
      body: { error: 'db_unavailable', message: 'database is unavailable, retry later' },
      headers: { 'retry-after': '5' },
    };
  }
  const pgCode = pgErrorCode(error);
  if (pgCode && RACE_CODES.has(pgCode)) {
    return { status: 409, body: { error: 'conflict', message: 'concurrent change, retry' } };
  }
  if (!(error instanceof DomainError)) return undefined;
  return {
    status: STATUS[error.code],
    body: { error: error.code, message: error.message },
    ...(error.code === 'db_unavailable' ? { headers: { 'retry-after': '5' } } : {}),
  };
};
