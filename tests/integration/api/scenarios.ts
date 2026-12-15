import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';

/**
 * Сценарії S1–S8 і випадки помилок зі spec — через HTTP. Той самий набір запускається на
 * статичних даних (етап 1) і на PostgreSQL (етап 2): поведінка API не має залежати від сховища.
 */

interface Split {
  userId: string;
  amount: number;
}
interface ReplyBody {
  id: string;
  error: string;
  email: string;
  splits: Split[];
  balances: { userId: string; net: number }[];
  transfers: unknown[];
}
interface Reply {
  status: number;
  body: ReplyBody;
  headers: Headers;
}

const client = (base: string) => {
  const call = async (
    method: string,
    path: string,
    {
      user,
      body,
      headers,
    }: { user?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<Reply> => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(user ? { 'x-user-id': user } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      ...(body !== undefined
        ? { body: typeof body === 'string' ? body : JSON.stringify(body) }
        : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined, headers: res.headers };
  };
  return {
    get: (path: string, opts?: Parameters<typeof call>[2]) => call('GET', path, opts),
    post: (path: string, opts?: Parameters<typeof call>[2]) => call('POST', path, opts),
    del: (path: string, opts?: Parameters<typeof call>[2]) => call('DELETE', path, opts),
  };
};

const NOBODY = '00000000-0000-4000-8000-000000000000';

export const runApiScenarios = (label: string, makeApp: () => Promise<Server> | Server) => {
  describe(`API — ${label}`, () => {
    let server: Server;
    let api: ReturnType<typeof client>;
    let seq = 0;

    before(async () => {
      server = await makeApp();
      await new Promise<void>((resolve) => server.listen(0, resolve));
      api = client(`http://localhost:${(server.address() as AddressInfo).port}`);
    });
    after(() => new Promise<void>((resolve) => server.close(() => resolve())));

    const createUser = async (name = 'User') => {
      seq += 1;
      const res = await api.post('/users', {
        body: { email: `${name}.${seq}.${Date.now()}@test.io`, name },
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body.id as string;
    };

    /** Група з творцем a і учасниками b, c. */
    const groupOfThree = async () => {
      const [a, b, c] = [await createUser('A'), await createUser('B'), await createUser('C')];
      const group = await api.post('/groups', { user: a, body: { name: 'Trip' } });
      assert.equal(group.status, 201);
      const id = group.body.id as string;
      for (const m of [b, c]) {
        assert.equal(
          (await api.post(`/groups/${id}/members`, { user: a, body: { userId: m } })).status,
          201,
        );
      }
      return { id, a, b, c };
    };

    const netOf = async (groupId: string, user: string) => {
      const res = await api.get(`/groups/${groupId}/balances`, { user });
      assert.equal(res.status, 200);
      return Object.fromEntries(res.body.balances.map((b) => [b.userId, b.net]));
    };

    describe('S1 користувачі', () => {
      test('створення нормалізує email (Q5); повтор → 409 email_taken', async () => {
        const email = `Vlad.${Date.now()}@X.io`;
        const created = await api.post('/users', { body: { email: `  ${email} `, name: 'Vlad' } });
        assert.equal(created.status, 201);
        assert.equal(created.body.email, email.toLowerCase());
        const dup = await api.post('/users', { body: { email: email.toUpperCase(), name: 'V2' } });
        assert.equal(dup.status, 409);
        assert.equal(dup.body.error, 'email_taken');
      });
      test('невалідне тіло → 400', async () => {
        assert.equal(
          (await api.post('/users', { body: { email: 'no-at', name: 'X' } })).status,
          400,
        );
        assert.equal((await api.post('/users', { body: '{"email":' })).body.error, 'invalid_json');
      });
    });

    describe('S2–S3 групи й учасники', () => {
      test('без X-User-Id → 401', async () => {
        assert.equal((await api.post('/groups', { body: { name: 'G' } })).status, 401);
      });
      test('творець — учасник; додати існуючого → 409 already_member; не-учасник додає → 403', async () => {
        const g = await groupOfThree();
        const again = await api.post(`/groups/${g.id}/members`, {
          user: g.a,
          body: { userId: g.b },
        });
        assert.equal(again.body.error, 'already_member');
        const outsider = await createUser('Out');
        const byOutsider = await api.post(`/groups/${g.id}/members`, {
          user: outsider,
          body: { userId: outsider },
        });
        assert.equal(byOutsider.status, 403);
        const unknown = await api.post(`/groups/${g.id}/members`, {
          user: g.a,
          body: { userId: NOBODY },
        });
        assert.equal(unknown.status, 404);
      });
      test('невідома група → 404; невідома валюта → 400', async () => {
        const a = await createUser();
        assert.equal((await api.get(`/groups/${NOBODY}/balances`, { user: a })).status, 404);
        assert.equal(
          (await api.post('/groups', { user: a, body: { name: 'G', currency: 'XXX' } })).status,
          400,
        );
      });
    });

    describe('S4 витрати', () => {
      test('equal: 1000 на трьох → 334/333/333, баланси сходяться в 0', async () => {
        const g = await groupOfThree();
        const res = await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: { paidBy: g.a, title: 'Таксі', amount: 1000, participants: [g.a, g.b, g.c] },
        });
        assert.equal(res.status, 201);
        const total = res.body.splits.reduce((sum, x) => sum + x.amount, 0);
        assert.equal(total, 1000);
        const net = await netOf(g.id, g.a);
        assert.equal(
          Object.values(net).reduce((sum: number, x) => sum + Number(x), 0),
          0,
        );
      });
      test('exact, percent, shares (Q3); нульова частка дозволена (Q2)', async () => {
        const g = await groupOfThree();
        const exact = await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: {
            paidBy: g.a,
            title: 'E',
            amount: 100,
            splitType: 'exact',
            splits: [
              { userId: g.b, amount: 100 },
              { userId: g.c, amount: 0 },
            ],
          },
        });
        assert.equal(exact.status, 201);
        const percent = await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: {
            paidBy: g.a,
            title: 'P',
            amount: 100,
            splitType: 'percent',
            splits: [
              { userId: g.a, percent: 33.33 },
              { userId: g.b, percent: 33.33 },
              { userId: g.c, percent: 33.34 },
            ],
          },
        });
        assert.deepEqual(
          percent.body.splits.map((x) => x.amount),
          [33, 33, 34],
        );
        const shares = await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: {
            paidBy: g.a,
            title: 'S',
            amount: 100,
            splitType: 'shares',
            splits: [
              { userId: g.a, weight: 1 },
              { userId: g.b, weight: 1 },
              { userId: g.c, weight: 1 },
            ],
          },
        });
        // 33.(3) кожному: хвости рівні → зайва копійка першому в списку
        assert.deepEqual(
          shares.body.splits.map((x) => x.amount),
          [34, 33, 33],
        );
      });
      test('помилки: Σ часток ≠ сума, Σ% ≠ 100, сума 0 → 400; не-учасник у частці → 403', async () => {
        const g = await groupOfThree();
        const post = (body: object) => api.post(`/groups/${g.id}/expenses`, { user: g.a, body });
        const bad = await post({
          paidBy: g.a,
          title: 'x',
          amount: 100,
          splitType: 'exact',
          splits: [{ userId: g.b, amount: 99 }],
        });
        assert.equal(bad.body.error, 'invalid_amount');
        assert.equal(
          (
            await post({
              paidBy: g.a,
              title: 'x',
              amount: 100,
              splitType: 'percent',
              splits: [{ userId: g.b, percent: 90 }],
            })
          ).status,
          400,
        );
        assert.equal(
          (await post({ paidBy: g.a, title: 'x', amount: 0, participants: [g.a] })).body.error,
          'invalid_amount',
        );
        assert.equal(
          (await post({ paidBy: g.a, title: 'x', amount: 10, participants: [g.a, g.a] })).body
            .error,
          'invalid_input',
        );
        const outsider = await createUser();
        assert.equal(
          (await post({ paidBy: g.a, title: 'x', amount: 10, participants: [outsider] })).status,
          403,
        );
      });
      test('Idempotency-Key: дубль → та сама витрата; інше тіло → 409 (Q4)', async () => {
        const g = await groupOfThree();
        const body = { paidBy: g.a, title: 'Квитки', amount: 600, participants: [g.a, g.b] };
        const headers = { 'idempotency-key': `k-${Date.now()}` };
        const first = await api.post(`/groups/${g.id}/expenses`, { user: g.a, body, headers });
        const second = await api.post(`/groups/${g.id}/expenses`, { user: g.a, body, headers });
        assert.equal(second.status, 201);
        assert.equal(second.body.id, first.body.id);
        assert.equal((await netOf(g.id, g.a))[g.a], 300, 'витрата врахована один раз');
        const other = await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: { ...body, amount: 601 },
          headers,
        });
        assert.equal(other.status, 409);
        assert.equal(other.body.error, 'idempotency_conflict');
      });
      test('Idempotency-Key: однаковий ключ у різних юзерів — дві окремі витрати, без 409', async () => {
        const g = await groupOfThree();
        const headers = { 'idempotency-key': 'retry-1' };
        const byA = await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: { paidBy: g.a, title: 'Таксі', amount: 200, participants: [g.a, g.b] },
          headers,
        });
        const byB = await api.post(`/groups/${g.id}/expenses`, {
          user: g.b,
          body: { paidBy: g.b, title: 'Кава', amount: 100, participants: [g.a, g.b] },
          headers,
        });
        assert.equal(byA.status, 201);
        assert.equal(byB.status, 201, 'чужий ключ не дає 409');
        assert.notEqual(byB.body.id, byA.body.id, 'і не повертає чужу витрату');
        assert.equal(
          (await netOf(g.id, g.a))[g.a],
          50,
          'враховано обидві: +100 за таксі, −50 за каву',
        );
      });
      test('Idempotency-Key: той самий юзер і група в іншому регістрі UUID — це повтор, не дубль', async () => {
        const g = await groupOfThree();
        const body = { paidBy: g.a, title: 'Квитки', amount: 400, participants: [g.a, g.b] };
        const headers = { 'idempotency-key': 'case-1' };
        const first = await api.post(`/groups/${g.id}/expenses`, { user: g.a, body, headers });
        const retry = await api.post(`/groups/${g.id.toUpperCase()}/expenses`, {
          user: g.a.toUpperCase(),
          body,
          headers,
        });
        assert.equal(retry.status, 201);
        assert.equal(retry.body.id, first.body.id);
        assert.equal((await netOf(g.id, g.a))[g.a], 200, 'витрата врахована один раз');
      });
      test('Idempotency-Key довший за 200 символів → 400, а не обрізання (інакше різні ключі злипаються)', async () => {
        const g = await groupOfThree();
        const res = await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: { paidBy: g.a, title: 'x', amount: 10, participants: [g.a] },
          headers: { 'idempotency-key': 'k'.repeat(201) },
        });
        assert.equal(res.status, 400);
        assert.equal(res.body.error, 'invalid_idempotency_key');
      });
    });

    describe('S5–S7 баланси, розрахунок, вихід', () => {
      test('розрахунок обнуляє борг; переказ собі → 400; вихід з боргом → 409, без — 204', async () => {
        const g = await groupOfThree();
        await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: { paidBy: g.a, title: 'Обід', amount: 900, participants: [g.a, g.b, g.c] },
        });
        const balances = await api.get(`/groups/${g.id}/balances`, { user: g.b });
        assert.equal(balances.body.transfers.length, 2);

        assert.equal(
          (await api.post(`/groups/${g.id}/leave`, { user: g.b })).body.error,
          'non_zero_balance',
        );
        const self = await api.post(`/groups/${g.id}/settlements`, {
          user: g.b,
          body: { fromUserId: g.b, toUserId: g.b, amount: 300 },
        });
        assert.equal(self.status, 400);
        const paid = await api.post(`/groups/${g.id}/settlements`, {
          user: g.b,
          body: { fromUserId: g.b, toUserId: g.a, amount: 300 },
        });
        assert.equal(paid.status, 201);
        assert.equal((await netOf(g.id, g.a))[g.b], 0);
        assert.equal((await api.post(`/groups/${g.id}/leave`, { user: g.b })).status, 204);

        // Q1: той, хто вийшов, не бере участі в нових операціях і зникає з балансів
        const net = await netOf(g.id, g.a);
        assert.equal(net[g.b], undefined);
        const withLeft = await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: { paidBy: g.a, title: 'x', amount: 10, participants: [g.b] },
        });
        assert.equal(withLeft.status, 403);
        assert.equal((await api.post(`/groups/${g.id}/leave`, { user: g.b })).status, 403);

        // Q1: повернення в групу
        assert.equal(
          (await api.post(`/groups/${g.id}/members`, { user: g.a, body: { userId: g.b } })).status,
          201,
        );
        assert.equal((await netOf(g.id, g.a))[g.b], 0);
      });
    });

    describe('S8 видалення витрати (Q7, Q9)', () => {
      test('лише платник або творець; учасник вийшов → 409; погашена витрата → зворотний борг', async () => {
        const g = await groupOfThree();
        const create = async (payer: string) =>
          (
            await api.post(`/groups/${g.id}/expenses`, {
              user: payer,
              body: { paidBy: payer, title: 'x', amount: 600, participants: [g.b, g.c] },
            })
          ).body.id as string;

        const byB = await create(g.b);
        assert.equal(
          (await api.del(`/groups/${g.id}/expenses/${byB}`, { user: g.c })).body.error,
          'forbidden',
        );
        assert.equal(
          (await api.del(`/groups/${g.id}/expenses/${byB}`, { user: g.a })).status,
          204,
          'творець групи',
        );
        assert.equal((await api.del(`/groups/${g.id}/expenses/${byB}`, { user: g.a })).status, 404);

        const byA = await create(g.a);
        await api.post(`/groups/${g.id}/settlements`, {
          user: g.c,
          body: { fromUserId: g.c, toUserId: g.a, amount: 300 },
        });
        await api.post(`/groups/${g.id}/settlements`, {
          user: g.b,
          body: { fromUserId: g.b, toUserId: g.a, amount: 300 },
        });
        assert.equal((await api.post(`/groups/${g.id}/leave`, { user: g.c })).status, 204);
        assert.equal(
          (await api.del(`/groups/${g.id}/expenses/${byA}`, { user: g.a })).body.error,
          'participant_left',
        );

        await api.post(`/groups/${g.id}/members`, { user: g.a, body: { userId: g.c } });
        const byA2 = await create(g.a);
        await api.post(`/groups/${g.id}/settlements`, {
          user: g.b,
          body: { fromUserId: g.b, toUserId: g.a, amount: 300 },
        });
        assert.equal(
          (await api.del(`/groups/${g.id}/expenses/${byA2}`, { user: g.a })).status,
          204,
        );
        assert.equal((await netOf(g.id, g.a))[g.b], 300, 'Q9: переплата лишається як плюс');
      });
    });

    describe('Аудит: те, що зелені тести не перевіряли', () => {
      test('паралельні дублі з тим самим Idempotency-Key → одна витрата, однакові відповіді', async () => {
        const g = await groupOfThree();
        const body = { paidBy: g.a, title: 'Паралель', amount: 900, participants: [g.a, g.b, g.c] };
        const headers = { 'idempotency-key': `par-${Date.now()}` };
        const replies = await Promise.all(
          Array.from({ length: 8 }, () =>
            api.post(`/groups/${g.id}/expenses`, { user: g.a, body, headers }),
          ),
        );
        assert.deepEqual(new Set(replies.map((r) => r.status)), new Set([201]));
        assert.equal(new Set(replies.map((r) => r.body.id)).size, 1, 'одна витрата на всі дублі');
        for (const r of replies)
          assert.deepEqual(r.body, replies[0]?.body, 'повтор — та сама відповідь, не лише id');
        assert.equal((await netOf(g.id, g.a))[g.a], 600, 'витрата врахована один раз');
      });

      test('гонка: вихід з групи паралельно з витратою на цього учасника — стан узгоджений', async () => {
        for (let round = 0; round < 20; round += 1) {
          const g = await groupOfThree();
          const [left, expense] = await Promise.all([
            api.post(`/groups/${g.id}/leave`, { user: g.b }),
            api.post(`/groups/${g.id}/expenses`, {
              user: g.a,
              body: { paidBy: g.a, title: 'Гонка', amount: 300, participants: [g.a, g.b, g.c] },
            }),
          ]);
          const net = await netOf(g.id, g.a);
          if (left.status === 204) {
            // b вийшов → витрата з його часткою не мала записатися, і клієнт має знати чому:
            // саме 403 not_a_member, а не загальний 409 conflict від тригера БД.
            assert.equal(expense.status, 403, `раунд ${round}: ${JSON.stringify(expense.body)}`);
            assert.equal(expense.body.error, 'not_a_member');
            assert.equal(net[g.a], 0, `раунд ${round}: баланси змінилися відхиленою витратою`);
          } else {
            assert.equal(left.body.error, 'non_zero_balance');
            assert.equal(expense.status, 201);
            assert.equal(net[g.b], -100);
          }
        }
      });

      test('відхилені запити не змінюють стан', async () => {
        const g = await groupOfThree();
        await api.post(`/groups/${g.id}/expenses`, {
          user: g.a,
          body: { paidBy: g.a, title: 'База', amount: 300, participants: [g.a, g.b, g.c] },
        });
        const before = await netOf(g.id, g.a);
        const outsider = await createUser();
        const rejected = [
          await api.post(`/groups/${g.id}/expenses`, {
            user: g.a,
            body: {
              paidBy: g.a,
              title: 'x',
              amount: 100,
              splitType: 'exact',
              splits: [{ userId: g.b, amount: 99 }],
            },
          }),
          await api.post(`/groups/${g.id}/expenses`, {
            user: g.a,
            body: { paidBy: g.a, title: 'x', amount: 100, participants: [g.a, outsider] },
          }),
          await api.post(`/groups/${g.id}/expenses`, {
            user: outsider,
            body: { paidBy: outsider, title: 'x', amount: 100, participants: [outsider] },
          }),
          await api.post(`/groups/${g.id}/settlements`, {
            user: g.b,
            body: { fromUserId: g.b, toUserId: outsider, amount: 100 },
          }),
          await api.post(`/groups/${g.id}/leave`, { user: g.b }),
        ];
        assert.ok(
          rejected.every((r) => r.status >= 400),
          rejected.map((r) => r.status).join(),
        );
        assert.deepEqual(await netOf(g.id, g.a), before);
      });
    });

    test('кожна відповідь має X-Request-Id; переданий клієнтом зберігається', async () => {
      const res = await api.get('/health', { headers: { 'x-request-id': 'req-from-client' } });
      assert.equal(res.headers.get('x-request-id'), 'req-from-client');
    });
  });
};
