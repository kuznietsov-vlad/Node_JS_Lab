import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import postgres from 'postgres';
import { migrate } from '../../scripts/db/migrate.ts';

/**
 * Рев'ю студента (Завдання 3): раннер міграцій — lock і транзакція на файл; витрата без
 * часток не комітиться (міграція 003). Потрібен TEST_DATABASE_URL.
 */
const adminUrl = process.env.TEST_DATABASE_URL;
const migrationsDir = join(import.meta.dirname, '..', '..', 'db', 'migrations');
const files = readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

if (!adminUrl) {
  test('міграції: пропущено — TEST_DATABASE_URL не задано', { skip: true }, () => {});
} else {
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  const created: string[] = [];
  const freshDb = async () => {
    const name = `dilymo_mig_${process.pid}_${Date.now()}_${created.length}`;
    await admin.unsafe(`CREATE DATABASE ${name}`);
    created.push(name);
    const url = new URL(adminUrl);
    url.pathname = `/${name}`;
    return url.toString();
  };
  after(async () => {
    for (const name of created) await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });

  describe('scripts/db/migrate.ts', () => {
    test('3 паралельні запуски: кожна міграція застосована рівно один раз', async () => {
      const url = await freshDb();
      const runs = await Promise.all([migrate(url), migrate(url), migrate(url)]);
      assert.deepEqual(runs.flat().sort(), files, 'разом застосовано кожен файл один раз');
      const db = postgres(url, { max: 1 });
      const rows = await db`SELECT version FROM schema_migrations ORDER BY version`;
      await db.end();
      assert.deepEqual(
        rows.map((r) => r.version),
        files,
      );
    });

    test('міграція впала посередині → відкочена повністю й не записана', async () => {
      const url = await freshDb();
      const dir = mkdtempSync(join(tmpdir(), 'dilymo-mig-'));
      try {
        for (const f of files) copyFileSync(join(migrationsDir, f), join(dir, f));
        writeFileSync(
          join(dir, '900_broken.sql'),
          'CREATE TABLE half_done (id INT);\nINSERT INTO half_done VALUES (1);\nSELECT 1 / 0;\n',
        );
        await assert.rejects(migrate(url, dir), /division by zero/);
        const db = postgres(url, { max: 1 });
        const [table] = await db`SELECT to_regclass('half_done') AS t`;
        const versions = (await db`SELECT version FROM schema_migrations`).map((r) => r.version);
        await db.end();
        assert.equal(table?.t, null, 'DDL зламаної міграції відкочено');
        assert.deepEqual(versions.sort(), files, 'попередні застосовано, зламана — ні');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('файл із власним BEGIN/COMMIT відхиляється до виконання', async () => {
      const url = await freshDb();
      const dir = mkdtempSync(join(tmpdir(), 'dilymo-mig-'));
      try {
        writeFileSync(join(dir, '001_tx.sql'), 'BEGIN;\nCREATE TABLE t (id INT);\nCOMMIT;\n');
        await assert.rejects(migrate(url, dir), /керує транзакцією сам/);
        const db = postgres(url, { max: 1 });
        const [table] = await db`SELECT to_regclass('t') AS t`;
        await db.end();
        assert.equal(table?.t, null);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('інваріант «витрата має частки» (міграція 003)', () => {
    let url: string;
    before(async () => {
      url = await freshDb();
      await migrate(url);
    });

    test('витрата без жодної частки не комітиться; з частками — комітиться', async () => {
      const db = postgres(url, { max: 1, onnotice: () => {} });
      try {
        const [user] =
          await db`INSERT INTO users (email, name) VALUES ('m@t.io', 'M') RETURNING id`;
        const [group] =
          await db`INSERT INTO groups (name, created_by) VALUES ('G', ${user?.id}) RETURNING id`;
        await db`INSERT INTO group_members (group_id, user_id) VALUES (${group?.id}, ${user?.id})`;

        await assert.rejects(
          db.begin(
            (tx) => tx`
            INSERT INTO expenses (group_id, paid_by, title, amount)
            VALUES (${group?.id}, ${user?.id}, 'Без часток', 500)`,
          ),
          (error: { code?: string }) => error.code === '23514',
        );
        const [{ count }] = (await db`SELECT count(*)::int AS count FROM expenses`) as unknown as [
          { count: number },
        ];
        assert.equal(count, 0, 'витрату без часток відкочено');

        await db.begin(async (tx) => {
          const [e] = await tx`
            INSERT INTO expenses (group_id, paid_by, title, amount)
            VALUES (${group?.id}, ${user?.id}, 'З частками', 500) RETURNING id`;
          await tx`INSERT INTO expense_splits (expense_id, user_id, amount) VALUES (${e?.id}, ${user?.id}, 500)`;
        });
        const [{ net }] = (await db`SELECT net::int AS net FROM group_balances`) as unknown as [
          { net: number },
        ];
        assert.equal(net, 0, 'баланс групи сходиться');
      } finally {
        await db.end();
      }
    });
  });
}
