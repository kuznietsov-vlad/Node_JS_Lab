import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { logger } from '../logger.ts';

/**
 * Три фази змін БД (рішення студента, Завдання 4; adr/0012). Усі — в одному образі, окремими
 * командами `node dist/cli.js <фаза>`, і всі сумісні зі старою версією коду, що ще обслуговує
 * трафік під час blue-green:
 *
 * 1. `structure` (db/migrations) — на старті контейнера перед сервером. Advisory lock, файл +
 *    запис у schema_migrations — одна транзакція, `lock_timeout` (за замовчуванням 5 с): якщо
 *    таблицю тримає стара версія, міграція швидко падає, новий контейнер не стає готовим, а
 *    старий працює далі — без зависання й нескінченного рестарту.
 * 2. `indexes` (db/indexes) — `CREATE INDEX CONCURRENTLY` поза транзакцією, після перемикання
 *    трафіку. INVALID-індекс після обірваного прогону видаляється й створюється знову.
 * 3. `data` (db/data) — ідемпотентні оновлення даних батчами: файл — одна інструкція, що
 *    змінює ≤ N рядків; повторюється, доки не змінить 0. Кожен батч — окрема коротка транзакція.
 */

export const DB_DIR = join(import.meta.dirname, '..', '..', '..', 'db');

const LOCKS = { structure: 7_261_843_001, indexes: 7_261_843_002, data: 7_261_843_003 } as const;
// `END;` не перевіряємо: так закінчується тіло кожної PL/pgSQL-функції.
const TX_CONTROL = /^\s*(BEGIN|START\s+TRANSACTION|COMMIT|ROLLBACK)\s*;/im;
const CONCURRENT_INDEX =
  /^\s*CREATE\s+(UNIQUE\s+)?INDEX\s+CONCURRENTLY\s+IF\s+NOT\s+EXISTS\s+("?)([a-z0-9_]+)\2/im;

export interface MigratorOptions {
  /** `lock_timeout` для DDL структури (рішення студента: 5 с) */
  readonly lockTimeout?: string;
  /** межа одного оператора структури — довгі зміни мають іти в `indexes`/`data` */
  readonly statementTimeout?: string;
  /** пауза між батчами даних, мс — щоб не забирати весь I/O у живого трафіку */
  readonly batchPauseMs?: number;
  /** запобіжник від нескінченного циклу в некоректному скрипті даних */
  readonly maxBatches?: number;
}

const sqlFiles = (dir: string): string[] => {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
  } catch {
    return [];
  }
};

const connect = (url: string) => postgres(url, { max: 1, onnotice: () => {} });
type Sql = ReturnType<typeof connect>;

const withLock = async <T>(url: string, key: number, fn: (sql: Sql) => Promise<T>): Promise<T> => {
  const sql = connect(url);
  try {
    // max: 1 — сесійний lock і всі запити на одному з'єднанні
    await sql`SELECT pg_advisory_lock(${key})`;
    try {
      await sql`CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      return await fn(sql);
    } finally {
      await sql`SELECT pg_advisory_unlock(${key})`;
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
};

const appliedVersions = async (sql: Sql, prefix: string): Promise<Set<string>> =>
  new Set(
    (await sql<{ version: string }[]>`SELECT version FROM schema_migrations`)
      .map((r) => r.version)
      .filter((v) => (prefix ? v.startsWith(prefix) : !v.includes('/')))
      .map((v) => v.slice(prefix.length)),
  );

/** Фаза 1: структура. Повертає застосовані файли. */
export const migrateStructure = (
  url: string,
  dir = join(DB_DIR, 'migrations'),
  { lockTimeout = '5s', statementTimeout = '60s' }: MigratorOptions = {},
): Promise<string[]> =>
  withLock(url, LOCKS.structure, async (sql) => {
    // Застосовані читаються вже під lock: паралельний запуск, що чекав, побачить чужі міграції.
    const applied = await appliedVersions(sql, '');
    const done: string[] = [];
    for (const file of sqlFiles(dir)) {
      if (applied.has(file)) continue;
      const body = readFileSync(join(dir, file), 'utf8');
      if (TX_CONTROL.test(body)) {
        throw new Error(
          `migrate: ${file} керує транзакцією сам (BEGIN/COMMIT) — приберіть, транзакцію відкриває раннер`,
        );
      }
      const started = performance.now();
      await sql.begin(async (tx) => {
        await tx.unsafe(
          `SET LOCAL lock_timeout = '${lockTimeout}'; SET LOCAL statement_timeout = '${statementTimeout}'`,
        );
        await tx.unsafe(body);
        await tx`INSERT INTO schema_migrations (version) VALUES (${file})`;
      });
      logger.info('migrate.structure.applied', {
        file,
        durationMs: Math.round(performance.now() - started),
      });
      done.push(file);
    }
    return done;
  });

/** Фаза 2: важкі індекси `CONCURRENTLY` поза транзакцією. */
export const buildIndexes = (
  url: string,
  dir = join(DB_DIR, 'indexes'),
  { lockTimeout = '5s' }: MigratorOptions = {},
): Promise<string[]> =>
  withLock(url, LOCKS.indexes, async (sql) => {
    const applied = await appliedVersions(sql, 'indexes/');
    const done: string[] = [];
    for (const file of sqlFiles(dir)) {
      if (applied.has(file)) continue;
      const body = readFileSync(join(dir, file), 'utf8');
      const match = CONCURRENT_INDEX.exec(body);
      if (
        !match ||
        body
          .replace(/--[^\n]*/g, '')
          .split(';')
          .filter((s) => s.trim()).length !== 1
      ) {
        throw new Error(
          `indexes: ${file} має містити рівно одну інструкцію CREATE INDEX CONCURRENTLY IF NOT EXISTS <ім'я>`,
        );
      }
      const name = match[3] as string;
      // Обірваний CONCURRENTLY лишає INVALID-індекс, який IF NOT EXISTS пропустив би.
      const [existing] = await sql<{ valid: boolean }[]>`
        SELECT i.indisvalid AS valid FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid
        WHERE c.relname = ${name}`;
      if (existing && !existing.valid) {
        logger.warn('migrate.indexes.invalid_rebuilt', { file, index: name });
        await sql.unsafe(`DROP INDEX CONCURRENTLY IF EXISTS ${name}`);
      }
      const started = performance.now();
      // Без statement_timeout: на великій таблиці індекс будується довго, але не блокує записи.
      await sql.unsafe(`SET lock_timeout = '${lockTimeout}'; SET statement_timeout = 0`);
      await sql.unsafe(body);
      await sql`INSERT INTO schema_migrations (version) VALUES (${`indexes/${file}`})`;
      logger.info('migrate.indexes.applied', {
        file,
        index: name,
        durationMs: Math.round(performance.now() - started),
      });
      done.push(file);
    }
    return done;
  });

/** Фаза 3: оновлення даних батчами. */
export const migrateData = (
  url: string,
  dir = join(DB_DIR, 'data'),
  { batchPauseMs = 50, maxBatches = 100_000 }: MigratorOptions = {},
): Promise<string[]> =>
  withLock(url, LOCKS.data, async (sql) => {
    const applied = await appliedVersions(sql, 'data/');
    const done: string[] = [];
    for (const file of sqlFiles(dir)) {
      if (applied.has(file)) continue;
      const body = readFileSync(join(dir, file), 'utf8');
      if (TX_CONTROL.test(body)) throw new Error(`data: ${file} не має керувати транзакцією`);
      let batches = 0;
      let rows = 0;
      for (;;) {
        // Кожен батч — окрема транзакція: оновлені рядки одразу видно, блокування короткі.
        const result = await sql.unsafe(body);
        if (result.count === 0) break;
        rows += result.count;
        batches += 1;
        if (batches >= maxBatches)
          throw new Error(`data: ${file} не зійшовся за ${maxBatches} батчів`);
        await new Promise((resolve) => setTimeout(resolve, batchPauseMs));
      }
      await sql`INSERT INTO schema_migrations (version) VALUES (${`data/${file}`})`;
      logger.info('migrate.data.applied', { file, batches, rows });
      done.push(file);
    }
    return done;
  });

/** Seed — лише тестові дані (рішення студента): вручну або при першому розгортанні, не в міграціях. */
export const seed = async (url: string, file = join(DB_DIR, 'seed', 'demo.sql')): Promise<void> => {
  const sql = connect(url);
  try {
    await sql.begin((tx) => tx.unsafe(readFileSync(file, 'utf8')));
    logger.info('seed.applied', { file });
  } finally {
    await sql.end({ timeout: 5 });
  }
};

/** Файли структури, яких ще немає в БД, — для `/ready`. */
export const structureFiles = (dir = join(DB_DIR, 'migrations')): string[] => sqlFiles(dir);
