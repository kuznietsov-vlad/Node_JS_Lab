import assert from 'node:assert/strict';
import type { AddressInfo, Socket } from 'node:net';
import { createConnection, createServer } from 'node:net';
import { after, before, describe, test } from 'node:test';
import postgres from 'postgres';
import { migrate } from '../../scripts/db/migrate.ts';
import { postgresRepositories } from '../../src/app/postgres.ts';
import { createApp } from '../../src/app/server.ts';
import { connectDb, type Db } from '../../src/platform/db/index.ts';
import { configureLogger } from '../../src/platform/logger.ts';
import { runApiScenarios } from './api/scenarios.ts';

/**
 * Етап 2: той самий набір сценаріїв на PostgreSQL. Потрібен TEST_DATABASE_URL на службову БД
 * ізольованого інстансу (не 5432–5434), напр. postgres://postgres@localhost:55432/postgres.
 * Кожен прогін створює окрему базу й видаляє її після себе.
 */
const adminUrl = process.env.TEST_DATABASE_URL;
configureLogger({ level: 'silent' });

if (!adminUrl) {
  test('PostgreSQL: пропущено — TEST_DATABASE_URL не задано', { skip: true }, () => {});
} else {
  const dbName = `dilymo_test_${process.pid}_${Date.now()}`;
  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;
  const testUrl = url.toString();
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  let db: Db;

  before(async () => {
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    await migrate(testUrl);
    db = await connectDb({ url: testUrl });
  });
  after(async () => {
    await db?.close();
    await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  });

  runApiScenarios('PostgreSQL', () =>
    createApp({ version: 'test', repositories: () => postgresRepositories(db) }),
  );

  describe('PostgreSQL: збої й транзакції', () => {
    test('ретрай на 40001: транзакція повторюється й завершується (≤ 3 спроби)', async () => {
      let attempts = 0;
      const result = await db.transaction(async () => {
        attempts += 1;
        if (attempts === 1) {
          await db.sql`DO $$ BEGIN RAISE EXCEPTION 'simulated' USING ERRCODE = '40001'; END $$`;
        }
        return 'ok';
      });
      assert.equal(result, 'ok');
      assert.equal(attempts, 2);
    });

    test('після 3 невдалих спроб помилка виходить назовні', async () => {
      let attempts = 0;
      await assert.rejects(
        db.transaction(async () => {
          attempts += 1;
          await db.sql`DO $$ BEGIN RAISE EXCEPTION 'deadlock' USING ERRCODE = '40P01'; END $$`;
        }),
      );
      assert.equal(attempts, 3);
    });

    test('на старті БД недоступна → connectDb падає одразу', async () => {
      const dead = new URL(testUrl);
      dead.port = '1';
      await assert.rejects(connectDb({ url: dead.toString() }));
    });

    test('БД впала під час роботи → 503 з Retry-After', async () => {
      // TCP-проксі до PostgreSQL, який можна «вимкнути».
      const target = new URL(testUrl);
      const sockets = new Set<Socket>();
      const proxy = createServer((client) => {
        const upstream = createConnection(Number(target.port || 5432), target.hostname);
        sockets.add(client).add(upstream);
        client.pipe(upstream).pipe(client);
        const drop = () => {
          client.destroy();
          upstream.destroy();
        };
        client.on('error', drop);
        upstream.on('error', drop);
      });
      await new Promise<void>((resolve) => proxy.listen(0, resolve));
      const viaProxy = new URL(testUrl);
      viaProxy.hostname = '127.0.0.1';
      viaProxy.port = String((proxy.address() as AddressInfo).port);
      const flaky = await connectDb({ url: viaProxy.toString(), max: 1 });
      const app = createApp({ version: 'test', repositories: () => postgresRepositories(flaky) });
      await new Promise<void>((resolve) => app.listen(0, resolve));
      try {
        proxy.close();
        for (const s of sockets) s.destroy();
        const res = await fetch(`http://localhost:${(app.address() as AddressInfo).port}/users`, {
          method: 'POST',
          body: JSON.stringify({ email: `down.${Date.now()}@test.io`, name: 'Down' }),
        });
        assert.equal(res.status, 503);
        assert.equal(res.headers.get('retry-after'), '5');
      } finally {
        app.close();
        await flaky.close().catch(() => {});
      }
    });
  });

  describe('PostgreSQL: логи й N+1', () => {
    const withApp = async (fn: (base: string) => Promise<void>) => {
      const app = createApp({ version: 'test', repositories: () => postgresRepositories(db) });
      await new Promise<void>((resolve) => app.listen(0, resolve));
      try {
        await fn(`http://localhost:${(app.address() as AddressInfo).port}`);
      } finally {
        app.close();
      }
    };

    const setup = async (base: string, expenses: number) => {
      const post = async (path: string, body: unknown, user?: string) =>
        (await fetch(`${base}${path}`, {
          method: 'POST',
          headers: user ? { 'x-user-id': user } : {},
          body: JSON.stringify(body),
        }).then(async (r) => {
          const text = await r.text();
          return text ? JSON.parse(text) : {};
        })) as { id: string };
      const [a, b] = [
        await post('/users', { email: `n1a.${Date.now()}.${expenses}@t.io`, name: 'A' }),
        await post('/users', { email: `n1b.${Date.now()}.${expenses}@t.io`, name: 'B' }),
      ];
      const g = await post('/groups', { name: 'N+1' }, a.id);
      await post(`/groups/${g.id}/members`, { userId: b.id }, a.id);
      for (let i = 0; i < expenses; i += 1) {
        await post(
          `/groups/${g.id}/expenses`,
          { paidBy: a.id, title: `e${i}`, amount: 100, participants: [a.id, b.id] },
          a.id,
        );
      }
      return { groupId: g.id, user: a.id };
    };

    const queriesFor = async (base: string, path: string, user: string, requestId: string) => {
      const lines: { bp: string; msg: string }[] = [];
      configureLogger({ level: 'debug', sink: (line) => lines.push(JSON.parse(line)) });
      try {
        const res = await fetch(`${base}${path}`, {
          headers: { 'x-user-id': user, 'x-request-id': requestId },
        });
        assert.equal(res.status, 200);
      } finally {
        configureLogger({ level: 'silent' });
      }
      return lines;
    };

    test('баланси: кількість SQL-запитів не залежить від кількості витрат (немає N+1)', async () => {
      await withApp(async (base) => {
        const small = await setup(base, 1);
        const big = await setup(base, 25);
        const count = async (s: { groupId: string; user: string }, id: string) =>
          (await queriesFor(base, `/groups/${s.groupId}/balances`, s.user, id)).filter(
            (l) => l.msg === 'db.query',
          ).length;
        assert.equal(await count(big, 'n1-big'), await count(small, 'n1-small'));
      });
    });

    test('20 паралельних запитів: SQL-рядки кожного мають лише його ID (ізоляція AsyncLocalStorage)', async () => {
      await withApp(async (base) => {
        const s = await setup(base, 3);
        const lines: { bp: string; msg: string }[] = [];
        configureLogger({ level: 'debug', sink: (line) => lines.push(JSON.parse(line)) });
        try {
          const ids = Array.from({ length: 20 }, (_, i) => `par-${i}`);
          const replies = await Promise.all(
            ids.map((id) =>
              fetch(`${base}/groups/${s.groupId}/balances`, {
                headers: { 'x-user-id': s.user, 'x-request-id': id },
              }),
            ),
          );
          assert.ok(replies.every((r) => r.status === 200));
          const perRequest = ids.map((id) => {
            const own = lines.filter((l) => l.bp === id);
            const count = (msg: string) => own.filter((l) => l.msg === msg).length;
            return `${count('http.request')}/${count('db.query')}/${count('db.result')}/${count('http.response')}`;
          });
          // однаковий запит → однаковий набір рядків; змішування ID дало б різні лічильники
          assert.equal(new Set(perRequest).size, 1, perRequest.join(' '));
          assert.match(perRequest[0] ?? '', /^1\/[1-9]\d*\/[1-9]\d*\/1$/);
          assert.deepEqual(
            lines.filter((l) => !ids.includes(l.bp)),
            [],
          );
        } finally {
          configureLogger({ level: 'silent' });
        }
      });
    });

    test('кожен рядок логу, включно з SQL і результатом, містить business-process ID', async () => {
      await withApp(async (base) => {
        const s = await setup(base, 2);
        const lines = await queriesFor(
          base,
          `/groups/${s.groupId}/balances`,
          s.user,
          'bp-balances',
        );
        assert.ok(lines.some((l) => l.msg === 'db.query'));
        assert.ok(lines.some((l) => l.msg === 'db.result'));
        assert.deepEqual(
          lines.filter((l) => l.bp !== 'bp-balances'),
          [],
        );
      });
    });
  });
}
