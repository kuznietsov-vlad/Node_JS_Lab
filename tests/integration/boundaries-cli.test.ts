import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const script = join(import.meta.dirname, '..', '..', 'scripts', 'check-boundaries.ts');

test("рев'ю 4.3: без папки src — зрозуміле повідомлення замість ENOENT", () => {
  const dir = mkdtempSync(join(tmpdir(), 'dilymo-'));
  try {
    copyFileSync(
      join(import.meta.dirname, '..', '..', 'boundaries.json'),
      join(dir, 'boundaries.json'),
    );
    const run = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /папки src\/ не знайдено/);
    assert.doesNotMatch(run.stderr, /ENOENT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
