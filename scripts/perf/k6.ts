/**
 * Сценарії навантаження Dilymo (Завдання 5). k6 виконує TypeScript напряму.
 *   k6 run -e SCENARIO=read_hot -e VUS=10 -e DURATION=30s -e BASE=http://127.0.0.1:3900 \
 *          -e FIXTURE=/abs/path/fixture.json scripts/perf/k6.ts
 * Сценарії (рішення студента: усі):
 *   read_hot      GET баланси «гарячої» групи (30% усіх витрат)
 *   read_typical  GET баланси випадкової звичайної групи
 *   write         POST витрата з Idempotency-Key (30% — у гарячу групу)
 *   mixed         80% читання / 20% запис, той самий розподіл груп
 */
import http from 'k6/http';
import { check } from 'k6';

interface Group {
  readonly id: string;
  readonly members: readonly string[];
}
interface Fixture {
  readonly hot: Group;
  readonly typical: readonly Group[];
}

const env = (name: string): string => {
  const value = __ENV[name];
  if (!value) throw new Error(`-e ${name}=… is required`);
  return value;
};
const fixture: Fixture = JSON.parse(open(env('FIXTURE')));
const base = env('BASE');
const scenario = env('SCENARIO');

export const options = {
  vus: Number(__ENV.VUS ?? 10),
  duration: __ENV.DURATION ?? '30s',
  summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'p(99)', 'max'],
  discardResponseBodies: true,
  // порог-заглушка: без нього k6 не експортує підметрики за тегом name у --summary-export
  thresholds: {
    'http_req_duration{name:GET balances hot}': ['max>=0'],
    'http_req_duration{name:GET balances typical}': ['max>=0'],
    'http_req_duration{name:POST expense}': ['max>=0'],
  },
};

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)] as T;
/** Розподіл як у даних: 30% запитів — у гарячу групу */
const group = (): Group => (Math.random() < 0.3 ? fixture.hot : pick(fixture.typical));

const readBalances = (g: Group, name: string): void => {
  const res = http.get(`${base}/groups/${g.id}/balances`, {
    headers: { 'x-user-id': g.members[0] as string },
    tags: { name },
  });
  check(res, { 'balances 200': (r) => r.status === 200 });
};

const writeExpense = (g: Group): void => {
  const payer = pick(g.members);
  const others = g.members.filter((m) => m !== payer);
  const participants = [payer, pick(others), pick(others)].filter((m, i, a) => a.indexOf(m) === i);
  const res = http.post(
    `${base}/groups/${g.id}/expenses`,
    JSON.stringify({ paidBy: payer, title: 'k6', amount: 300 * participants.length, participants }),
    {
      headers: {
        'content-type': 'application/json',
        'x-user-id': payer,
        'idempotency-key': `k6-${__VU}-${__ITER}-${Date.now()}`,
      },
      tags: { name: 'POST expense' },
    },
  );
  check(res, { 'expense 201': (r) => r.status === 201 });
};

export default (): void => {
  switch (scenario) {
    case 'read_hot':
      readBalances(fixture.hot, 'GET balances hot');
      break;
    case 'read_typical':
      readBalances(pick(fixture.typical), 'GET balances typical');
      break;
    case 'write':
      writeExpense(group());
      break;
    case 'mixed':
      if (Math.random() < 0.8) {
        const g = group();
        readBalances(g, g === fixture.hot ? 'GET balances hot' : 'GET balances typical');
      } else {
        writeExpense(group());
      }
      break;
    default:
      throw new Error(`unknown SCENARIO=${scenario}`);
  }
};
