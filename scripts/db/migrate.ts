/**
 * Сумісність із Завданнями 2–3: раннер переїхав у src/platform/db/migrator.ts, щоб потрапити
 * в зібраний образ. `migrate` — фаза структури.
 */
export { migrateStructure as migrate } from '../../src/platform/db/migrator.ts';

import { migrateStructure } from '../../src/platform/db/migrator.ts';

if (process.argv[1] === import.meta.filename) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('migrate: DATABASE_URL is not set');
    process.exit(1);
  }
  const done = await migrateStructure(url);
  console.log(done.length ? `migrate: applied ${done.join(', ')}` : 'migrate: up to date');
}
