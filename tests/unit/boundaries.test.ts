import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type BoundariesConfig,
  checkBoundaries,
  extractImports,
  findCycle,
} from '../../scripts/boundaries/check.ts';

const config: BoundariesConfig = {
  modules: { shared: [], users: ['shared'], groups: ['shared', 'users'] },
  externals: { postgres: ['src/platform/db/'] },
};
const dirs = ['shared', 'users', 'groups'];
const rules = (path: string, source: string, dirsOverride = dirs) =>
  checkBoundaries([{ path, source }], config, dirsOverride).map((v) => v.rule);

test('витягує статичні, type- і динамічні імпорти', () => {
  const src = `
    import { a } from './a.ts';
    import type { B } from "../b.ts";
    export { c } from './c.ts';
    import './side.ts';
    const d = await import('./d.ts');
  `;
  assert.deepEqual(extractImports(src), ['./a.ts', '../b.ts', './c.ts', './side.ts', './d.ts']);
});

test('дозволена залежність через index.ts — без порушень', () => {
  assert.deepEqual(
    rules('src/modules/groups/groups.service.ts', "import '../users/index.ts';"),
    [],
  );
});

test('залежність, якої немає в таблиці, — forbidden-dependency', () => {
  assert.deepEqual(rules('src/modules/users/users.service.ts', "import '../groups/index.ts';"), [
    'forbidden-dependency',
  ]);
});

test('імпорт внутрішнього файлу іншого модуля — public-api-only', () => {
  assert.deepEqual(
    rules('src/modules/groups/groups.service.ts', "import '../users/users.repository.ts';"),
    ['public-api-only'],
  );
});

test('npm-пакет у src без дозволу — external; node:* дозволено', () => {
  assert.deepEqual(rules('src/modules/users/x.ts', "import 'lodash'; import 'node:fs';"), [
    'external',
  ]);
});

test('platform не імпортує модулі домену', () => {
  assert.deepEqual(rules('src/platform/db/db.ts', "import '../../modules/users/index.ts';"), [
    'platform-isolation',
  ]);
});

test('папка модуля, якої немає в spec, — undeclared-module', () => {
  assert.deepEqual(rules('src/main.ts', '', [...dirs, 'payments']), ['undeclared-module']);
});

test('знаходить цикл у таблиці залежностей', () => {
  assert.deepEqual(findCycle({ a: ['b'], b: ['c'], c: ['a'] }), ['a', 'b', 'c', 'a']);
  assert.equal(findCycle(config.modules), undefined);
});

// Рев'ю студента №4 (ai/review-04-student.md)

test("рев'ю 4.1: імпорт директорії — окреме правило directory-import з точним поясненням", () => {
  assert.deepEqual(rules('src/modules/groups/a.ts', "import '../users';"), ['directory-import']);
  assert.deepEqual(rules('src/modules/groups/a.ts', "import '../users/';"), ['directory-import']);
});

test("рев'ю 4.2: закоментовані імпорти й рядки з текстом імпорту ігноруються", () => {
  const source = [
    "// import { x } from '../groups/index.ts';",
    "/* export * from '../groups/index.ts' */",
    'const s = "import x from \'../groups/index.ts\'";',
    "const t = `import y from '../groups/index.ts'`;",
  ].join('\n');
  assert.deepEqual(rules('src/modules/users/a.ts', source), []);
});

// Завдання 2: шари

test('SQL лише в репозиторіях: сервіс, що імпортує platform/db, — db-outside-repository', () => {
  assert.deepEqual(
    rules(
      'src/modules/users/users.service.ts',
      "import { connectDb } from '../../platform/db/index.ts';",
    ),
    ['db-outside-repository'],
  );
  assert.deepEqual(
    rules(
      'src/modules/users/users.repository.ts',
      "import type { Db } from '../../platform/db/index.ts';",
    ),
    [],
  );
});

test('роути не імпортують репозиторій — routes-layer', () => {
  assert.deepEqual(
    rules('src/modules/users/users.routes.ts', "import { x } from './users.repository.ts';"),
    ['routes-layer'],
  );
});

test('драйвер postgres — лише з platform/db', () => {
  assert.deepEqual(
    rules('src/modules/users/users.repository.ts', "import postgres from 'postgres';"),
    ['external-scope'],
  );
  assert.deepEqual(rules('src/platform/db/db.ts', "import postgres from 'postgres';"), []);
});

// --- Завдання 5: бібліотека-workspace ---------------------------------------------------------
const libConfig: BoundariesConfig = {
  modules: { shared: [], balances: ['shared'], users: ['shared'] },
  externals: { '@dilymo/balances': ['src/modules/balances/'] },
  libraries: { '@dilymo/balances': 'packages/balances/src' },
};
const libRules = (path: string, source: string) =>
  checkBoundaries([{ path, source }], libConfig, ['shared', 'balances', 'users']).map(
    (v) => v.rule,
  );

test('бібліотека: власні відносні імпорти — без порушень', () => {
  assert.deepEqual(libRules('packages/balances/src/index.ts', "export * from './service.ts';"), []);
});

test('бібліотека не імпортує node:*, npm-пакети і застосунок — лише DI', () => {
  for (const specifier of [
    'node:fs',
    'postgres',
    '../../../src/modules/shared/index.ts',
    '../../../src/platform/db/index.ts',
  ]) {
    assert.deepEqual(
      libRules('packages/balances/src/service.ts', `import x from '${specifier}';`),
      ['library-isolation'],
      specifier,
    );
  }
});

test('застосунок: бібліотеку імпортує лише модуль balances і лише з кореня пакета', () => {
  assert.deepEqual(
    libRules('src/modules/balances/balances.service.ts', "import * as L from '@dilymo/balances';"),
    [],
  );
  assert.deepEqual(
    libRules('src/modules/users/users.service.ts', "import * as L from '@dilymo/balances';"),
    ['external-scope'],
  );
  assert.deepEqual(
    libRules(
      'src/modules/balances/balances.service.ts',
      "import { x } from '@dilymo/balances/src/service.ts';",
    ),
    ['library-public-api'],
  );
});
