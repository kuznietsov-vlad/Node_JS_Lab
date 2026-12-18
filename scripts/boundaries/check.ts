import { posix } from 'node:path';
import ts from 'typescript';

export interface BoundariesConfig {
  /** модуль → модулі, від яких йому дозволено залежати */
  readonly modules: Readonly<Record<string, readonly string[]>>;
  /**
   * npm-пакет → префікси шляхів у src, звідки його дозволено імпортувати (усе інше — лише node:*).
   * Напр. `{ "postgres": ["src/platform/db/"] }`: драйвер БД не просочується в модулі.
   */
  readonly externals: Readonly<Record<string, readonly string[]>>;
  /**
   * Бібліотеки-workspace (Завдання 5): npm-ім'я → тека з вихідним кодом, напр.
   * `{ "@dilymo/balances": "packages/balances/src" }`. Код бібліотеки імпортує лише сам себе
   * (без node:*, npm-пакетів і застосунку); застосунок — лише корінь пакета, без підшляхів.
   */
  readonly libraries?: Readonly<Record<string, string>>;
}

export interface SourceFile {
  /** шлях відносно кореня репозиторію, з прямими слешами, напр. `src/modules/users/index.ts` */
  readonly path: string;
  readonly source: string;
}

export interface Violation {
  readonly file: string;
  readonly specifier: string;
  readonly rule: string;
  readonly message: string;
}

type Zone =
  | { readonly kind: 'module'; readonly name: string; readonly rest: string }
  | { readonly kind: 'platform' }
  | { readonly kind: 'app' }
  | { readonly kind: 'library'; readonly name: string; readonly root: string }
  | { readonly kind: 'other' };

/**
 * Імпорти через парсер TypeScript (не регулярку): коментарі й рядкові літерали ігноруються,
 * статичні, type-only, re-export і динамічні `import('…')` — враховуються (adr/0006).
 */
export const extractImports = (source: string): string[] =>
  ts.preProcessFile(source, true, true).importedFiles.map((file) => file.fileName);

const zoneOf = (path: string, libraries: BoundariesConfig['libraries'] = {}): Zone => {
  for (const [name, root] of Object.entries(libraries)) {
    if (path === root || path.startsWith(`${root}/`)) return { kind: 'library', name, root };
  }
  const parts = path.split('/');
  if (parts[0] !== 'src') return { kind: 'other' };
  if (parts[1] === 'modules' && parts[2]) {
    return { kind: 'module', name: parts[2], rest: parts.slice(3).join('/') };
  }
  if (parts[1] === 'platform') return { kind: 'platform' };
  if (parts[1] === 'app' || parts[1] === 'main.ts') return { kind: 'app' };
  return { kind: 'other' };
};

/** Знаходить цикл у графі дозволених залежностей (має бути ацикличним за spec). */
export const findCycle = (modules: BoundariesConfig['modules']): string[] | undefined => {
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (node: string): string[] | undefined => {
    if (state.get(node) === 'done') return undefined;
    if (state.get(node) === 'visiting') return [...stack.slice(stack.indexOf(node)), node];
    state.set(node, 'visiting');
    stack.push(node);
    for (const dep of modules[node] ?? []) {
      const cycle = visit(dep);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(node, 'done');
    return undefined;
  };
  for (const node of Object.keys(modules)) {
    const cycle = visit(node);
    if (cycle) return cycle;
  }
  return undefined;
};

export const checkBoundaries = (
  files: readonly SourceFile[],
  config: BoundariesConfig,
  moduleDirs: readonly string[],
): Violation[] => {
  const violations: Violation[] = [];
  const declared = Object.keys(config.modules);

  for (const dir of moduleDirs) {
    if (!declared.includes(dir)) {
      violations.push({
        file: `src/modules/${dir}`,
        specifier: '',
        rule: 'undeclared-module',
        message: `модуля "${dir}" немає в таблиці модулів spec.md / boundaries.json`,
      });
    }
  }
  for (const name of declared) {
    for (const dep of config.modules[name] ?? []) {
      if (!declared.includes(dep)) {
        violations.push({
          file: 'boundaries.json',
          specifier: dep,
          rule: 'unknown-dependency',
          message: `"${name}" залежить від неоголошеного модуля "${dep}"`,
        });
      }
    }
  }
  const cycle = findCycle(config.modules);
  if (cycle) {
    violations.push({
      file: 'boundaries.json',
      specifier: '',
      rule: 'cycle',
      message: `цикл у дозволених залежностях: ${cycle.join(' → ')}`,
    });
  }

  const libraries = config.libraries ?? {};

  for (const file of files) {
    const from = zoneOf(file.path, libraries);
    for (const specifier of extractImports(file.source)) {
      const fail = (rule: string, message: string) =>
        violations.push({ file: file.path, specifier, rule, message });

      if (from.kind === 'library') {
        const resolved = specifier.startsWith('.')
          ? posix.normalize(posix.join(posix.dirname(file.path), specifier))
          : '';
        if (!resolved.startsWith(`${from.root}/`)) {
          fail(
            'library-isolation',
            `бібліотека "${from.name}" імпортує лише власні файли (без node:*, npm-пакетів і застосунку) — залежності приходять через DI`,
          );
        }
        continue;
      }

      if (!specifier.startsWith('.')) {
        const library = Object.keys(libraries).find(
          (name) => specifier === name || specifier.startsWith(`${name}/`),
        );
        if (library && specifier !== library) {
          fail('library-public-api', `бібліотеку "${library}" імпортують лише з кореня пакета`);
          continue;
        }
        if (specifier.startsWith('node:')) continue;
        if (from.kind === 'other') continue;
        const pkg = specifier.startsWith('@')
          ? specifier.split('/').slice(0, 2).join('/')
          : (specifier.split('/')[0] ?? specifier);
        const allowedIn = config.externals[pkg];
        if (!allowedIn) {
          fail('external', `пакет "${pkg}" не дозволений у src (див. boundaries.json → externals)`);
        } else if (!allowedIn.some((prefix) => file.path.startsWith(prefix))) {
          fail(
            'external-scope',
            `пакет "${pkg}" дозволено імпортувати лише з ${allowedIn.join(', ')}`,
          );
        }
        continue;
      }

      const target = zoneOf(posix.normalize(posix.join(posix.dirname(file.path), specifier)));

      const targetPath = posix.normalize(posix.join(posix.dirname(file.path), specifier));
      const fileName = posix.basename(file.path);
      // Завдання 2: SQL і транзакції — лише в репозиторіях.
      if (
        from.kind === 'module' &&
        targetPath.startsWith('src/platform/db/') &&
        !fileName.endsWith('.repository.ts')
      ) {
        fail('db-outside-repository', 'доступ до БД (platform/db) — лише з *.repository.ts');
      }
      // Роути знають лише HTTP: сервіс, а не репозиторій чи БД.
      if (
        fileName.endsWith('.routes.ts') &&
        (/\.(repository|memory)(\.ts)?$/.test(targetPath) ||
          targetPath.startsWith('src/platform/db/'))
      ) {
        fail('routes-layer', 'роути викликають сервіси, а не репозиторії чи БД');
      }
      if (from.kind === 'platform' && (target.kind === 'module' || target.kind === 'app')) {
        fail('platform-isolation', 'platform не знає про модулі домену й composition root');
      }
      if (from.kind === 'module' && target.kind === 'app') {
        fail('no-app-import', 'модуль не імпортує composition root (src/app)');
      }
      if (target.kind === 'module' && target.rest === '' && from.kind !== 'other') {
        fail(
          'directory-import',
          `імпорт директорії "${target.name}" не працює в Node ESM — вкажіть ../${target.name}/index.ts`,
        );
        continue;
      }
      if (from.kind === 'module' && target.kind === 'module' && from.name !== target.name) {
        const allowed = config.modules[from.name] ?? [];
        if (!allowed.includes(target.name)) {
          fail('forbidden-dependency', `"${from.name}" не може залежати від "${target.name}"`);
        } else if (target.rest !== 'index.ts') {
          fail('public-api-only', `імпорт з "${target.name}" лише через його index.ts`);
        }
      }
      if (from.kind !== 'module' && from.kind !== 'other' && target.kind === 'module') {
        if (target.rest !== 'index.ts') {
          fail('public-api-only', `імпорт з "${target.name}" лише через його index.ts`);
        }
      }
    }
  }
  return violations;
};
