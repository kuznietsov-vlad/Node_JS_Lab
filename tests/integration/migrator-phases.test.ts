import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import postgres from 'postgres';
import { createApp } from '../../src/app/server.ts';
import { resolveVersion } from '../../src/app/version.ts';
import {
  buildIndexes,
  connectDb,
  DB_DIR,
  migrateData,
  migrateStructure,
  postgresReadiness,
  seed,
} from '../../src/platform/db/index.ts';

/** Фази міграцій Завдання 4 (рішення студента, adr/0012). Потрібен TEST_DATABASE_URL. */
const adminUrl = process.env.TEST_DATABASE_URL;

test('production без GIT_SHA → процес не стартує; з GIT_SHA → саме він', () => {
  assert.throws(() => resolveVersion({ NODE_ENV: 'production' }), /GIT_SHA is not set/);
  assert.equal(resolveVersion({ NODE_ENV: 'production', GIT_SHA: 'abc123' }), 'abc123');
});

if (!adminUrl) {
  test('фази міграцій: пропущено — TEST_DATABASE_URL не задано', { skip: true }, () => {});
} else {
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  const created: string[] = [];
  const freshDb = async () => {
    const name = `dilymo_ph_${process.pid}_${Date.now()}_${created.length}`;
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
  const tempDir = (files: Record<string, string>, copyFrom?: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'dilymo-ph-'));
    if (copyFrom)
      for (const f of readdirSync(copyFrom)) copyFileSync(join(copyFrom, f), join(dir, f));
    for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
    return dir;
  };

  describe('структура: lock_timeout', () => {
    test('таблицю тримає «стара версія» → міграція падає за секунди, а не висить', async () => {
      const url = await freshDb();
      await migrateStructure(url);
      const holder = postgres(url, { max: 1, onnotice: () => {} });
      const dir = tempDir(
        { '900_alter.sql': 'ALTER TABLE expenses ADD COLUMN probe INT;' },
        join(DB_DIR, 'migrations'),
      );
      try {
        let release!: () => void;
        const released = new Promise<void>((r) => {
          release = r;
        });
        const holding = holder.begin(async (tx) => {
          await tx`LOCK TABLE expenses IN ACCESS SHARE MODE`;
          await released;
        });
        await new Promise((r) => setTimeout(r, 200));
        const started = Date.now();
        await assert.rejects(
          migrateStructure(url, dir, { lockTimeout: '1s' }),
          (e: { code?: string }) => e.code === '55P03',
        );
        assert.ok(Date.now() - started < 5000, `чекала ${Date.now() - started} мс`);
        release();
        await holding;
        const db = postgres(url, { max: 1 });
        const rows = await db`SELECT 1 FROM schema_migrations WHERE version = '900_alter.sql'`;
        await db.end();
        assert.equal(rows.length, 0, 'невдала міграція не записана — наступний старт повторить її');
      } finally {
        await holder.end();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('індекси CONCURRENTLY', () => {
    const valid = async (url: string) => {
      const db = postgres(url, { max: 1 });
      const [row] =
        await db`SELECT i.indisvalid AS v FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid
                             WHERE c.relname = 'idx_expenses_created_by'`;
      await db.end();
      return row?.v as boolean | undefined;
    };

    test('створюються поза транзакцією; повтор — без змін; INVALID перестворюється', async () => {
      const url = await freshDb();
      await migrateStructure(url);
      assert.deepEqual(await buildIndexes(url), [
        '001_expenses_created_by.sql',
        '002_expense_splits_group_id_missing.sql',
        '003_expense_splits_group_user.sql',
      ]);
      assert.equal(await valid(url), true);
      assert.deepEqual(await buildIndexes(url), []);

      // Імітуємо обірваний CONCURRENTLY: індекс є, але INVALID, і крок ще не записаний.
      const db = postgres(url, { max: 1, onnotice: () => {} });
      await db`UPDATE pg_index SET indisvalid = false WHERE indexrelid = 'idx_expenses_created_by'::regclass`;
      await db`DELETE FROM schema_migrations WHERE version = 'indexes/001_expenses_created_by.sql'`;
      await db.end();
      assert.equal(await valid(url), false);
      assert.deepEqual(await buildIndexes(url), ['001_expenses_created_by.sql']);
      assert.equal(await valid(url), true, 'IF NOT EXISTS сам по собі лишив би INVALID-індекс');
    });

    test('файл без CONCURRENTLY або з кількома інструкціями відхиляється', async () => {
      const url = await freshDb();
      await migrateStructure(url);
      for (const body of [
        'CREATE INDEX IF NOT EXISTS i1 ON expenses (title);',
        'CREATE INDEX CONCURRENTLY IF NOT EXISTS i2 ON expenses (title); DROP TABLE users;',
      ]) {
        const dir = tempDir({ '001_bad.sql': body });
        try {
          await assert.rejects(
            buildIndexes(url, dir),
            /рівно одну інструкцію CREATE INDEX CONCURRENTLY/,
          );
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    });
  });

  describe('оновлення даних батчами', () => {
    test('2500 старих витрат заповнюються батчами по 1000; повтор — без змін', async () => {
      const url = await freshDb();
      await migrateStructure(url);
      const db = postgres(url, { max: 1, onnotice: () => {} });
      try {
        const [u] = await db`INSERT INTO users (email, name) VALUES ('b@t.io', 'B') RETURNING id`;
        const [g] =
          await db`INSERT INTO groups (name, created_by) VALUES ('G', ${u?.id}) RETURNING id`;
        await db`INSERT INTO group_members (group_id, user_id) VALUES (${g?.id}, ${u?.id})`;
        // «Старі» витрати без created_by — як записала б версія до міграції 004.
        await db.begin(
          (tx) => tx`
          WITH e AS (
            INSERT INTO expenses (group_id, paid_by, title, amount)
            SELECT ${g?.id}, ${u?.id}, 'old ' || n, 100 FROM generate_series(1, 2500) n RETURNING id)
          INSERT INTO expense_splits (expense_id, user_id, amount) SELECT id, ${u?.id}, 100 FROM e`,
        );
        assert.deepEqual(await migrateData(url, undefined, { batchPauseMs: 0 }), [
          '001_backfill_expenses_created_by.sql',
          '002_backfill_expense_splits_group_id.sql',
        ]);
        const [left] = await db`SELECT count(*)::int AS n FROM expenses WHERE created_by IS NULL`;
        const [filled] =
          await db`SELECT count(*)::int AS n FROM expenses WHERE created_by = paid_by`;
        assert.equal(left?.n, 0);
        assert.equal(filled?.n, 2500);
        assert.deepEqual(await migrateData(url), [], 'крок записаний — повтор нічого не робить');
      } finally {
        await db.end();
      }
    });
  });

  describe('Завдання 5: expense_splits.group_id — expand (005) → indexes → data → contract (006)', () => {
    test('006 не застосовується, поки є незаповнені частки; після backfill баланси ті самі', async () => {
      const url = await freshDb();
      // «Реліз 1»: лише міграції 001–005
      const release1 = tempDir({});
      for (const f of readdirSync(join(DB_DIR, 'migrations')).filter((f) => f < '006')) {
        copyFileSync(join(DB_DIR, 'migrations', f), join(release1, f));
      }
      const db = postgres(url, { max: 1, onnotice: () => {} });
      try {
        await migrateStructure(url, release1);
        const [a] = await db`INSERT INTO users (email, name) VALUES ('a@t.io', 'A') RETURNING id`;
        const [b] = await db`INSERT INTO users (email, name) VALUES ('b@t.io', 'B') RETURNING id`;
        const [g] =
          await db`INSERT INTO groups (name, created_by) VALUES ('G', ${a?.id}) RETURNING id`;
        await db`INSERT INTO group_members (group_id, user_id) VALUES (${g?.id}, ${a?.id}), (${g?.id}, ${b?.id})`;
        await db.begin(
          (tx) => tx`
          WITH e AS (
            INSERT INTO expenses (group_id, paid_by, title, amount)
            SELECT ${g?.id}, ${a?.id}, 'e' || n, 200 FROM generate_series(1, 300) n RETURNING id)
          INSERT INTO expense_splits (expense_id, user_id, amount)
          SELECT id, u, 100 FROM e, unnest(ARRAY[${a?.id}, ${b?.id}]::uuid[]) u`,
        );
        // Тригер 005 заповнює group_id нових часток з витрати
        const [fresh] =
          await db`SELECT count(*)::int AS n FROM expense_splits WHERE group_id = ${g?.id}`;
        assert.equal(fresh?.n, 600);
        // «Старі» частки, записані до 005: group_id порожній
        await db`UPDATE expense_splits SET group_id = NULL`;
        const before = await db`SELECT user_id, net FROM group_balances ORDER BY user_id`;

        // «Реліз 2» до backfill → запобіжник 006
        await assert.rejects(migrateStructure(url), /backfill is not finished/);

        assert.ok((await buildIndexes(url)).includes('002_expense_splits_group_id_missing.sql'));
        await migrateData(url, undefined, { batchPauseMs: 0 });
        const [left] =
          await db`SELECT count(*)::int AS n FROM expense_splits WHERE group_id IS NULL`;
        assert.equal(left?.n, 0);

        assert.deepEqual(await migrateStructure(url), ['006_group_balances_by_split_group.sql']);
        const after = await db`SELECT user_id, net FROM group_balances ORDER BY user_id`;
        assert.deepEqual(after, before, 'нова формула view дає ті самі баланси');
        // A заплатив 300 × 200, його частка 300 × 100 → +30 000; B винен 30 000
        const net = new Map(after.map((r) => [r.user_id as string, Number(r.net)]));
        assert.equal(net.get(a?.id as string), 30_000);
        assert.equal(net.get(b?.id as string), -30_000);
      } finally {
        await db.end();
        rmSync(release1, { recursive: true, force: true });
      }
    });

    test('тригер бере group_id з витрати, навіть якщо застосунок передав інший', async () => {
      const url = await freshDb();
      await migrateStructure(url);
      const db = postgres(url, { max: 1, onnotice: () => {} });
      try {
        const [a] = await db`INSERT INTO users (email, name) VALUES ('c@t.io', 'C') RETURNING id`;
        const [g1] =
          await db`INSERT INTO groups (name, created_by) VALUES ('G1', ${a?.id}) RETURNING id`;
        const [g2] =
          await db`INSERT INTO groups (name, created_by) VALUES ('G2', ${a?.id}) RETURNING id`;
        await db`INSERT INTO group_members (group_id, user_id) VALUES (${g1?.id}, ${a?.id})`;
        const [row] = await db.begin(
          (tx) => tx`
          WITH e AS (INSERT INTO expenses (group_id, paid_by, title, amount)
                     VALUES (${g1?.id}, ${a?.id}, 'x', 100) RETURNING id)
          INSERT INTO expense_splits (expense_id, user_id, amount, group_id)
          SELECT id, ${a?.id}, 100, ${g2?.id} FROM e RETURNING group_id`,
        );
        assert.equal(row?.group_id, g1?.id);
      } finally {
        await db.end();
      }
    });
  });

  describe('seed і /ready', () => {
    test('seed ідемпотентний: повторний запуск нічого не дублює', async () => {
      const url = await freshDb();
      await migrateStructure(url);
      await seed(url);
      await seed(url);
      const db = postgres(url, { max: 1 });
      const [counts] = await db`SELECT (SELECT count(*) FROM users)::int AS users,
                                       (SELECT count(*) FROM expense_splits)::int AS splits`;
      const [net] = await db`SELECT sum(net)::int AS total FROM group_balances`;
      await db.end();
      assert.deepEqual({ ...counts }, { users: 3, splits: 3 });
      assert.equal(net?.total, 0);
    });

    test('/ready: 503, доки міграції структури не застосовано; потім 200', async () => {
      const url = await freshDb();
      const db = await connectDb({ url });
      const app = createApp({ version: 'test', readiness: postgresReadiness(db) });
      await new Promise<void>((r) => app.listen(0, r));
      const ready = () => fetch(`http://localhost:${(app.address() as AddressInfo).port}/ready`);
      try {
        const before = await ready();
        assert.equal(before.status, 503);
        assert.match(JSON.stringify(await before.json()), /pending: 001_init\.sql/);
        await migrateStructure(url);
        const afterMigrate = await ready();
        assert.equal(afterMigrate.status, 200);
        assert.deepEqual(await afterMigrate.json(), {
          status: 'ready',
          database: 'ok',
          migrations: 'ok',
        });
        const health = await fetch(
          `http://localhost:${(app.address() as AddressInfo).port}/health`,
        );
        assert.equal(health.status, 200, '/health лише про процес');
      } finally {
        app.close();
        await db.close();
      }
    });
  });
}
