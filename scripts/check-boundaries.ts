import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { type BoundariesConfig, checkBoundaries } from './boundaries/check.ts';

const root = process.cwd();

const walkAll = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walkAll(full) : [full];
  });
const walk = (dir: string): string[] => walkAll(dir).filter((f) => f.endsWith('.ts'));

const srcRoot = join(root, 'src');
if (!existsSync(srcRoot)) {
  console.error(`boundaries: папки src/ не знайдено в ${root} — запускайте з кореня проєкту`);
  process.exit(1);
}

const config = JSON.parse(readFileSync(join(root, 'boundaries.json'), 'utf8')) as BoundariesConfig;
// Код застосунку + вихідний код бібліотек-workspace (Завдання 5)
const libraryRoots = Object.values(config.libraries ?? {}).map((dir) => join(root, dir));
const sourceRoots = [srcRoot, ...libraryRoots.filter((dir) => existsSync(dir))];
const files = sourceRoots.flatMap(walk).map((full) => ({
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

// Завдання 5: жодного «сирого» JS у вихідному коді — лише TypeScript (dist/ — вивід збірки, не тут)
for (const full of sourceRoots.flatMap(walkAll)) {
  if (/\.(js|mjs|cjs|jsx)$/.test(full)) {
    violations.push({
      file: relative(root, full).split(sep).join('/'),
      specifier: '',
      rule: 'no-raw-js',
      message: 'вихідний код — лише TypeScript (.ts)',
    });
  }
}

if (violations.length > 0) {
  console.error(`boundaries: ${violations.length} порушень меж модулів`);
  for (const v of violations) {
    console.error(`  [${v.rule}] ${v.file}${v.specifier ? ` → ${v.specifier}` : ''}: ${v.message}`);
  }
  process.exit(1);
}
console.log(
  `boundaries: OK (${files.length} файлів, ${moduleDirs.length} модулів, бібліотек: ${libraryRoots.length})`,
);
