/**
 * Відтворює розгортання Завдання 5 на наповненій базі з вимірами (docs/task5/optimization.md):
 * реліз 1 (міграції без 006) → indexes → data → реліз 2 (006). Час кожної фази в секундах.
 *   node scripts/perf/deploy-phases.ts postgres://…/perf_copy
 */
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildIndexes,
  DB_DIR,
  migrateData,
  migrateStructure,
} from '../../src/platform/db/index.ts';

const url = process.argv[2];
if (!url) throw new Error('usage: node scripts/perf/deploy-phases.ts <database-url>');

const timed = async <T>(phase: string, run: () => Promise<T>): Promise<T> => {
  const start = performance.now();
  const result = await run();
  console.log(
    JSON.stringify({ phase, seconds: ((performance.now() - start) / 1000).toFixed(2), result }),
  );
  return result;
};

const release1 = mkdtempSync(join(tmpdir(), 'dilymo-release1-'));
try {
  for (const file of readdirSync(join(DB_DIR, 'migrations')).filter((f) => f < '006')) {
    copyFileSync(join(DB_DIR, 'migrations', file), join(release1, file));
  }
  await timed('release1:structure', () => migrateStructure(url, release1));
  await timed('release2:structure-before-backfill', () =>
    migrateStructure(url).then(
      () => 'applied (unexpected)',
      (error: Error) => `refused: ${error.message}`,
    ),
  );
  await timed('indexes', () => buildIndexes(url));
  await timed('data', () => migrateData(url));
  await timed('release2:structure', () => migrateStructure(url));
} finally {
  rmSync(release1, { recursive: true, force: true });
}
