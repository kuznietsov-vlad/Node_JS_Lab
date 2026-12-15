import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

/** Застосовує db/migrations/*.sql по порядку; застосовані записує в schema_migrations. */
export const migrate = async (
  url: string,
  dir = join(import.meta.dirname, '../../db/migrations'),
) => {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
    const applied = new Set(
      (await sql<{ version: string }[]>`SELECT version FROM schema_migrations`).map(
        (r) => r.version,
      ),
    );
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const done: string[] = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      await sql.unsafe(readFileSync(join(dir, file), 'utf8'));
      await sql`INSERT INTO schema_migrations (version) VALUES (${file})`;
      done.push(file);
    }
    return done;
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
