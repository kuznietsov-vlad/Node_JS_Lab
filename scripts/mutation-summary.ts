import { readFileSync } from 'node:fs';

/**
 * Стислий звіт Stryker (mutation-testing-report-schema) у Markdown: бал і список вижилих
 * мутантів — для класифікації в docs/task3/mutation-report.md.
 * Використання: node scripts/mutation-summary.ts reports/mutation/mutation.json
 */

interface Mutant {
  id: string;
  mutatorName: string;
  replacement?: string;
  status: string;
  location: { start: { line: number; column: number } };
}
interface Report {
  files: Record<string, { source: string; mutants: Mutant[] }>;
}

const path = process.argv[2] ?? 'reports/mutation/mutation.json';
const report = JSON.parse(readFileSync(path, 'utf8')) as Report;

for (const [file, { source, mutants }] of Object.entries(report.files)) {
  const lines = source.split('\n');
  const count = (status: string) => mutants.filter((m) => m.status === status).length;
  const detected = count('Killed') + count('Timeout');
  const valid = mutants.length - count('CompileError') - count('RuntimeError') - count('Ignored');
  console.log(`## ${file}\n`);
  console.log(
    `Бал мутацій: **${((detected / valid) * 100).toFixed(2)} %** — убито ${count('Killed')}, таймаут ${count('Timeout')}, вижило ${count('Survived')}, без покриття ${count('NoCoverage')} (усього ${mutants.length}).\n`,
  );
  const survived = mutants
    .filter((m) => m.status === 'Survived' || m.status === 'NoCoverage')
    .sort((a, b) => a.location.start.line - b.location.start.line);
  if (survived.length === 0) continue;
  console.log('| # | Рядок | Мутатор | Було | Стало |\n| --- | --- | --- | --- | --- |');
  for (const m of survived) {
    const line = m.location.start.line;
    const original = (lines[line - 1] ?? '').trim().replaceAll('|', '\\|');
    const replacement = (m.replacement ?? '').replace(/\s+/g, ' ').replaceAll('|', '\\|');
    console.log(`| ${m.id} | ${line} | ${m.mutatorName} | \`${original}\` | \`${replacement}\` |`);
  }
  console.log();
}
