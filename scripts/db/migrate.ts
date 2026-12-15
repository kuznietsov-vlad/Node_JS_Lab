import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

/**
 * Застосовує db/migrations/*.sql по порядку (рев'ю студента, Завдання 3):
 * - на час міграцій — advisory lock: два паралельні запуски не накочують ту саму міграцію двічі;
 * - кожен файл і запис у schema_migrations — одна транзакція: впала міграція → не записана й
 *   повністю відкочена.
 * Файли не керують транзакцією самі: BEGIN/COMMIT у файлі закомітили б транзакцію раннера
 * на середині, тож такий файл відхиляється.
 */

/** Довільний сталий ключ advisory lock для міграцій цього застосунку. */
const MIGRATIONS_LOCK = 7_261_843_001;
// `END;` не перевіряємо: так закінчується тіло кожної PL/pgSQL-функції.
const TX_CONTROL = /^\s*(BEGIN|START\s+TRANSACTION|COMMIT|ROLLBACK)\s*;/im;

export const migrate = async (
  url: string,
  dir = join(import.meta.dirname, '../../db/migrations'),
) => {
  // max: 1 — lock (сесійний) і всі транзакції на одному з'єднанні
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`SELECT pg_advisory_lock(${MIGRATIONS_LOCK})`;
    try {
      await sql`CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      // Читаємо застосовані вже під lock: паралельний запуск, що чекав, побачить чужі міграції.
      const applied = new Set(
        (await sql<{ version: string }[]>`SELECT version FROM schema_migrations`).map(
          (r) => r.version,
        ),
      );
      const done: string[] = [];
      for (const file of readdirSync(dir)
        .filter((f) => f.endsWith('.sql'))
        .sort()) {
        if (applied.has(file)) continue;
        const body = readFileSync(join(dir, file), 'utf8');
        if (TX_CONTROL.test(body)) {
          throw new Error(
            `migrate: ${file} керує транзакцією сам (BEGIN/COMMIT) — приберіть, транзакцію відкриває раннер`,
          );
        }
        await sql.begin(async (tx) => {
          await tx.unsafe(body);
          await tx`INSERT INTO schema_migrations (version) VALUES (${file})`;
        });
        done.push(file);
      }
      return done;
    } finally {
      await sql`SELECT pg_advisory_unlock(${MIGRATIONS_LOCK})`;
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
};

if (process.argv[1] === import.meta.filename) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('migrate: DATABASE_URL is not set');
    process.exit(1);
  }
  const done = await migrate(url);
  console.log(done.length ? `migrate: applied ${done.join(', ')}` : 'migrate: up to date');
}
