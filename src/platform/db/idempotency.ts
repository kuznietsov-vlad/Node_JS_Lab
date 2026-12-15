import type { Db } from './db.ts';

export interface IdempotencyKey {
  readonly scope: string;
  readonly key: string;
  readonly requestHash: string;
}

export type IdempotentOutcome<T> =
  | { readonly kind: 'fresh' | 'replay'; readonly result: T }
  | { readonly kind: 'conflict' };

/**
 * Ідемпотентність у поточній транзакції (рішення студента Q4): ключ і результат пишуться разом
 * з даними. Викликати під блокуванням групи — тоді дублі однієї групи йдуть по черзі.
 */
export const idempotent = async <T>(
  db: Db,
  request: IdempotencyKey | undefined,
  produce: () => Promise<T>,
): Promise<IdempotentOutcome<T>> => {
  if (!request) return { kind: 'fresh', result: await produce() };

  const [previous] = await db.sql<{ request_hash: string; response_body: T }>`
    SELECT request_hash, response_body FROM idempotency_keys
    WHERE scope = ${request.scope} AND idempotency_key = ${request.key}`;
  if (previous) {
    return previous.request_hash === request.requestHash
      ? { kind: 'replay', result: previous.response_body }
      : { kind: 'conflict' };
  }

  const result = await produce();
  await db.sql`
    INSERT INTO idempotency_keys (scope, idempotency_key, request_hash, status_code, response_body)
    VALUES (${request.scope}, ${request.key}, ${request.requestHash}, 201, ${result as object}::jsonb)`; // об'єкт, не рядок: драйвер серіалізує jsonb сам
  return { kind: 'fresh', result };
};
