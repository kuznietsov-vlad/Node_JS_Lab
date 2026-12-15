import type { Db } from './db.ts';
import { structureFiles } from './migrator.ts';

export interface Readiness {
  readonly ready: boolean;
  readonly checks: Readonly<Record<string, string>>;
}

/**
 * `/ready` (рішення студента): БД відповідає на `SELECT 1` і всі міграції структури з образу
 * застосовані. Проксі пускає трафік на новий колір лише при `ready: true`.
 */
export const postgresReadiness = (db: Db, timeoutMs = 2000) => {
  const expected = structureFiles();
  return async (): Promise<Readiness> => {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`no answer in ${timeoutMs} ms`)), timeoutMs).unref(),
    );
    try {
      await Promise.race([db.sql`SELECT 1`, timeout]);
    } catch (error) {
      return {
        ready: false,
        checks: { database: error instanceof Error ? error.message : 'error' },
      };
    }
    const rows = await db.sql<{ version: string }>`SELECT version FROM schema_migrations`.catch(
      () => [],
    );
    const applied = new Set(rows.map((r) => r.version));
    const pending = expected.filter((file) => !applied.has(file));
    return pending.length === 0
      ? { ready: true, checks: { database: 'ok', migrations: 'ok' } }
      : { ready: false, checks: { database: 'ok', migrations: `pending: ${pending.join(', ')}` } };
  };
};
