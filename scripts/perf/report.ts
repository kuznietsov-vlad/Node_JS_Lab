/**
 * Зведення бейзлайну (Завдання 5): для кожного сценарію й рівня VU — медіана та розкид
 * (min–max по повторах) p50/p95/p99, пропускна здатність, CPU Node vs CPU PostgreSQL,
 * частка часу запиту в базі й очікування I/O, піковий RSS.
 *   node scripts/perf/report.ts <dir-з-прогонами> > report.md
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Trend {
  readonly med: number;
  readonly 'p(95)': number;
  readonly 'p(99)': number;
  readonly avg: number;
  readonly max: number;
}
interface K6Summary {
  readonly metrics: {
    readonly http_req_duration: Trend;
    readonly http_reqs: { readonly count: number; readonly rate: number };
    readonly http_req_failed?: { readonly value: number };
    readonly [name: string]: unknown;
  };
}
interface RunMetrics {
  readonly scenario: string;
  readonly vus: number;
  readonly rep: number;
  readonly wall_s: number;
  readonly node_cpu_s: number;
  readonly pg_cpu_s: number;
  readonly node_rss_peak_kb: number;
  readonly expenses_after: number;
  readonly db: {
    readonly exec_ms: number;
    readonly io_read_ms: number;
    readonly io_write_ms: number;
    readonly calls: number;
    readonly temp_blks_written: number;
  };
}
interface Run {
  readonly m: RunMetrics;
  readonly k6: K6Summary;
}

const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/perf/report.ts <dir>');

const runs: Run[] = readdirSync(dir)
  .filter((f) => f.endsWith('.metrics.json'))
  .map((f) => {
    const base = f.replace('.metrics.json', '');
    return {
      m: JSON.parse(readFileSync(join(dir, f), 'utf8')) as RunMetrics,
      k6: JSON.parse(readFileSync(join(dir, `${base}.k6.json`), 'utf8')) as K6Summary,
    };
  });

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};
const spread = (xs: readonly number[], digits = 1): string =>
  `${median(xs).toFixed(digits)} (${Math.min(...xs).toFixed(digits)}–${Math.max(...xs).toFixed(digits)})`;

const groups = new Map<string, Run[]>();
for (const r of runs) {
  const key = `${r.m.scenario}|${r.m.vus}`;
  groups.set(key, [...(groups.get(key) ?? []), r]);
}

const order = ['read_hot', 'read_typical', 'write', 'mixed'];
const keys = [...groups.keys()].sort((a, b) => {
  const [sa, va] = a.split('|');
  const [sb, vb] = b.split('|');
  return order.indexOf(sa as string) - order.indexOf(sb as string) || Number(va) - Number(vb);
});

const out: string[] = [];
out.push('Медіана по повторах, у дужках — min–max (розкид). Латентність у мс.', '');
out.push(
  '| Сценарій | VU | повт. | p50 | p95 | p99 | req/s | помилки | CPU Node, с | CPU PG, с | час у БД / Σ запитів | I/O wait БД, мс | temp-блоки | RSS піковий, МБ |',
);
out.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const key of keys) {
  const rs = groups.get(key) as Run[];
  const [scenario, vus] = key.split('|');
  const d = (r: Run) => r.k6.metrics.http_req_duration;
  // Σ часу всіх запитів ≈ кількість × середнє; частка, яку з цього провела база
  const dbShare = rs.map((r) => {
    const total = r.k6.metrics.http_reqs.count * d(r).avg;
    return total > 0 ? (100 * r.m.db.exec_ms) / total : 0;
  });
  out.push(
    `| ${scenario} | ${vus} | ${rs.length} | ${spread(rs.map((r) => d(r).med))} | ${spread(rs.map((r) => d(r)['p(95)']))} | ${spread(rs.map((r) => d(r)['p(99)']))} | ${spread(rs.map((r) => r.k6.metrics.http_reqs.rate))} | ${spread(
      rs.map((r) => 100 * (r.k6.metrics.http_req_failed?.value ?? 0)),
      2,
    )}% | ${spread(
      rs.map((r) => r.m.node_cpu_s),
      2,
    )} | ${spread(
      rs.map((r) => r.m.pg_cpu_s),
      2,
    )} | ${spread(dbShare, 0)}% | ${spread(
      rs.map((r) => r.m.db.io_read_ms + r.m.db.io_write_ms),
      0,
    )} | ${spread(
      rs.map((r) => r.m.db.temp_blks_written),
      0,
    )} | ${spread(
      rs.map((r) => r.m.node_rss_peak_kb / 1024),
      0,
    )} |`,
  );
}

// Окремо по ендпоінтах у змішаному сценарії (теги name)
const mixed = runs.filter((r) => r.m.scenario === 'mixed');
if (mixed.length) {
  out.push('', 'Змішаний сценарій по ендпоінтах (медіана по повторах):', '');
  out.push('| VU | ендпоінт | p50 | p95 | p99 |', '| --- | --- | --- | --- | --- |');
  for (const vus of [...new Set(mixed.map((r) => r.m.vus))].sort((a, b) => a - b)) {
    for (const name of ['GET balances hot', 'GET balances typical', 'POST expense']) {
      const key = `http_req_duration{name:${name}}`;
      const ts = mixed
        .filter((r) => r.m.vus === vus)
        .map((r) => r.k6.metrics[key] as Trend | undefined)
        .filter((t): t is Trend => t !== undefined);
      if (ts.length) {
        out.push(
          `| ${vus} | ${name} | ${spread(ts.map((t) => t.med))} | ${spread(ts.map((t) => t['p(95)']))} | ${spread(ts.map((t) => t['p(99)']))} |`,
        );
      }
    }
  }
}
console.log(out.join('\n'));
