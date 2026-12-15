import { AsyncLocalStorage } from 'node:async_hooks';
import postgres from 'postgres';
import { logger } from '../logger.ts';

/**
 * Доступ до PostgreSQL через postgres.js (рішення студента Q10, adr/0007).
 * Цей модуль імпортують лише `*.repository.ts` і composition root (перевіряє `npm run boundaries`).
 */

export type Row = Record<string, unknown>;

export interface Db {
  /**
   * SQL tagged template: значення — завжди параметри, не конкатенація рядків. Усередині
   * `transaction()` автоматично виконується в тій самій транзакції (AsyncLocalStorage).
   */
  sql<T extends object = Row>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]>;
  /**
   * Транзакція з ретраєм на `40001`/`40P01` (≤ 3 спроби, рішення студента Q12). Вкладений виклик
   * використовує зовнішню транзакцію.
   */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** БД недоступна: з'єднання відмовлено, обірвано чи вийшов таймаут → 503. */
export class DbUnavailableError extends Error {
  constructor(cause: unknown) {
    super('database is unavailable', { cause });
    this.name = 'DbUnavailableError';
  }
}

/** Код помилки PostgreSQL (`23505`, `23503`, …) або undefined. */
export const pgErrorCode = (error: unknown): string | undefined =>
  error instanceof postgres.PostgresError ? error.code : undefined;

/** Ім'я порушеного обмеження (напр. `users_email_key`). */
export const pgConstraint = (error: unknown): string | undefined =>
  error instanceof postgres.PostgresError ? error.constraint_name : undefined;

const RETRYABLE = new Set(['40001', '40P01']);
const MAX_ATTEMPTS = 3;
const CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'ETIMEDOUT',
  'CONNECT_TIMEOUT',
  'CONNECTION_CLOSED',
  'CONNECTION_ENDED',
  'CONNECTION_DESTROYED',
  '57P01', // admin_shutdown
  '57P03', // cannot_connect_now
]);

const isConnectionError = (error: unknown): boolean => {
  const code = (error as { code?: string } | null)?.code;
  return typeof code === 'string' && CONNECTION_CODES.has(code);
};

const compact = (strings: TemplateStringsArray) =>
  strings
    .join('$?')
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export interface DbOptions {
  readonly url: string;
  readonly max?: number;
}

/**
 * Пул ініціалізується явно на старті й одразу перевіряється `SELECT now()` — без БД процес
 * падає на старті, а не на першому запиті (рекомендація завдання).
 */
export const connectDb = async ({ url, max = 10 }: DbOptions): Promise<Db> => {
  const pool = postgres(url, {
    max,
    idle_timeout: 20,
    connect_timeout: 5,
    onnotice: () => {},
    // BIGINT (суми в копійках) → number: значення в межах Number.MAX_SAFE_INTEGER.
    types: { bigint: { to: 20, from: [20], serialize: (v: number) => String(v), parse: Number } },
  });
  const txStorage = new AsyncLocalStorage<postgres.TransactionSql>();

  const db: Db = {
    async sql<T extends object = Row>(strings: TemplateStringsArray, ...values: unknown[]) {
      const tx = txStorage.getStore();
      const runner = (tx ?? pool) as unknown as (
        s: TemplateStringsArray,
        ...v: unknown[]
      ) => Promise<postgres.RowList<T[]>>;
      const text = compact(strings);
      const started = performance.now();
      // Кожна операція з БД і її результат — у лог з business-process ID (бере логер сам).
      logger.debug('db.query', { sql: text, params: values.length, tx: tx !== undefined });
      try {
        const rows = await runner(strings, ...values);
        logger.debug('db.result', {
          sql: text,
          rows: rows.count ?? rows.length,
          durationMs: Math.round(performance.now() - started),
        });
        return [...rows];
      } catch (error) {
        logger.warn('db.error', {
          sql: text,
          code: (error as { code?: string }).code,
          durationMs: Math.round(performance.now() - started),
        });
        if (isConnectionError(error)) throw new DbUnavailableError(error);
        throw error;
      }
    },

    async transaction<T>(fn: () => Promise<T>): Promise<T> {
      if (txStorage.getStore()) return fn();
      for (let attempt = 1; ; attempt += 1) {
        try {
          logger.debug('db.transaction.begin', { attempt });
          const result = (await pool.begin((tx) => txStorage.run(tx, fn))) as T;
          logger.debug('db.transaction.commit', { attempt });
          return result;
        } catch (error) {
          const code = pgErrorCode(error);
          logger.debug('db.transaction.rollback', { attempt, code });
          if (code && RETRYABLE.has(code) && attempt < MAX_ATTEMPTS) {
            logger.warn('db.transaction.retry', { attempt, code });
            continue;
          }
          if (isConnectionError(error)) throw new DbUnavailableError(error);
          throw error;
        }
      }
    },

    close: () => pool.end({ timeout: 5 }),
  };

  try {
    const [row] = await db.sql<{ now: Date }>`SELECT now() AS now`;
    logger.info('db.connected', { serverTime: row?.now });
  } catch (error) {
    await pool.end({ timeout: 1 }).catch(() => {});
    throw error;
  }
  return db;
};
