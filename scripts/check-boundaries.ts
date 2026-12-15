import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { type BoundariesConfig, checkBoundaries } from './boundaries/check.ts';

const root = process.cwd();

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });

const srcRoot = join(root, 'src');
if (!existsSync(srcRoot)) {
  console.error(`boundaries: папки src/ не знайдено в ${root} — запускайте з кореня проєкту`);
  process.exit(1);
}

const config = JSON.parse(readFileSync(join(root, 'boundaries.json'), 'utf8')) as BoundariesConfig;
const files = walk(srcRoot).map((full) => ({
  path: relative(root, full).split(sep).join('/'),
  source: readFileSync(full, 'utf8'),
}));
const modulesRoot = join(root, 'src/modules');
const moduleDirs = existsSync(modulesRoot)
  ? readdirSync(modulesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  : [];

const violations = checkBoundaries(files, config, moduleDirs);

if (violations.length > 0) {
  console.error(`boundaries: ${violations.length} порушень меж модулів`);
  for (const v of violations) {
    console.error(`  [${v.rule}] ${v.file}${v.specifier ? ` → ${v.specifier}` : ''}: ${v.message}`);
  }
  process.exit(1);
}
console.log(`boundaries: OK (${files.length} файлів, ${moduleDirs.length} модулів)`);
