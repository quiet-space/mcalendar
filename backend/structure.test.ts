import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path/posix';
import { test } from 'node:test';

// 레이어마다 가져올 수 있는 것 (설계 원칙 3.1). main.ts와 테스트는 레이어를 잇는 곳이라 제한이 없다
const allowed: Record<string, RegExp> = {
  domain: /^src\/domain\//,
  application: /^src\/(application|domain)\//,
  infrastructure: /^(src\/(infrastructure|domain)\/|src\/application\/ports\.ts$|node:|pg$|jose$)/,
  presentation: /^(src\/(presentation|application|domain)\/|node:|express$)/,
};

function problemsIn(file: string, source: string): string[] {
  const problems: string[] = [];
  const isTest = file.endsWith('.test.ts') || file.startsWith('test/');
  const layer = file.match(/^src\/(\w+)\//)?.[1];
  for (const [, specifier] of source.matchAll(/(?:\bfrom|\bimport|\bimport\()\s*['"]([^'"]+)['"]/g)) {
    const target = specifier.startsWith('.') ? join(dirname(file), specifier) : specifier;
    if (/^(\.\.|\/|\w:|file:)/.test(target)) problems.push(`${file}: 프로젝트 밖의 ${specifier} (LY-1)`);
    else if (layer && !isTest && !allowed[layer]?.test(target)) problems.push(`${file}: ${layer}에서 ${specifier} (LY-1)`);
  }
  if (!isTest && file !== 'src/infrastructure/clock.ts' && /Temporal\.Now|Date\.now\(|new Date\(\s*\)/.test(source)) {
    problems.push(`${file}: 현재 시각을 직접 읽음 (CN-6)`);
  }
  if (!isTest && !file.startsWith('src/infrastructure/postgres/') && source.includes('.query(')) {
    problems.push(`${file}: SQL (LY-2)`);
  }
  return problems;
}

test('모든 코드가 구조 규칙을 지킨다 (TQ-8)', () => {
  const files = globSync(['*.ts', 'src/**/*.ts', 'test/**/*.ts'], { cwd: import.meta.dirname })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file !== 'structure.test.ts');
  assert.ok(files.length > 0);
  assert.deepEqual(files.flatMap((file) => problemsIn(file, readFileSync(join(import.meta.dirname, file), 'utf8'))), []);
});

test('규칙을 어긴 코드를 찾아낸다', () => {
  const wrong: [string, string][] = [
    ['src/domain/a.ts', "import express from 'express';"],
    ['src/domain/a.ts', "import { hash } from 'node:crypto';"],
    ['src/domain/a.ts', "import type { Clock } from '../application/ports.ts';"],
    ['src/application/a.ts', "import { db } from '../infrastructure/postgres/db.ts';"],
    ['src/application/a.ts', "export { Pool } from 'pg';"],
    ['src/infrastructure/a.ts', "import { x } from '../application/auth.ts';"],
    ['src/infrastructure/a.ts', "import { x } from '../presentation/app.ts';"],
    ['src/presentation/a.ts', "import { x } from '../infrastructure/clock.ts';"],
    ['src/presentation/a.ts', "const x = await import('pg');"],
    ['test/a.test.ts', "import { x } from '../../frontend/src/types.ts';"],
    ['src/application/a.ts', 'const now = Date.now();'],
    ['src/application/a.ts', 'const now = new Date();'],
    ['src/domain/a.ts', 'const now = Temporal.Now.instant();'],
    ['src/application/a.ts', "await pool.query('SELECT 1');"],
  ];
  for (const [file, source] of wrong) assert.equal(problemsIn(file, source).length, 1, source);
  assert.deepEqual(problemsIn('src/infrastructure/postgres/a.ts', "import pg from 'pg';\nimport type { Clock } from '../../application/ports.ts';\npool.query('');"), []);
});

// 권한 표와 대조한다 (TQ-3). 표를 import하면 권한 테스트가 두 번 실행되므로 글자로 읽는다
function routeProblems(file: string, source: string, table: string): string[] {
  if (!file.endsWith('-routes.ts')) {
    return /\b(app|router)\.(get|post|put|patch|delete|all|route)\b/.test(source) ? [`${file}: 라우트는 *-routes.ts에 둔다`] : [];
  }
  return [...source.matchAll(/\brouter\.\w+/g)].flatMap(({ index }) => {
    const [, method, path] = source.slice(index).match(/^router\.(get|post|put|patch|delete)\('(\/[^']*)'/) ?? [];
    if (!method) return [`${file}: 읽을 수 없는 라우트 ${source.slice(index).split('\n')[0]}`];
    const line = `{ route: '${method.toUpperCase()} ${path}'`;
    return table.split('\n').some((row) => row.trimStart().startsWith(line)) ? [] : [`${file}: 권한 표에 없는 ${line} (TQ-3)`];
  });
}

test('모든 라우트가 권한 테스트의 표에 있다 (TQ-3)', () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8');
  const files = globSync('src/presentation/**/*.ts', { cwd: import.meta.dirname })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !file.endsWith('.test.ts'));
  assert.ok(files.some((file) => file.endsWith('-routes.ts')));
  assert.deepEqual(files.flatMap((file) => routeProblems(file, read(file), read('test/permissions.test.ts'))), []);
});

test('권한 표에 없는 라우트를 찾아낸다', () => {
  const table = "const routes = [\n  { route: 'GET /me' },\n  // { route: 'GET /hidden' },\n];";
  const wrong: [string, string][] = [
    ['src/presentation/a-routes.ts', "router.post('/me', handler);"],
    ['src/presentation/a-routes.ts', "router.get('/me/other', handler);"],
    ['src/presentation/a-routes.ts', "router.get('/hidden', handler);"],
    ['src/presentation/a-routes.ts', 'router.get(`/me`, handler);'],
    ['src/presentation/a-routes.ts', 'router.get(path, handler);'],
    ['src/presentation/a-routes.ts', "router.all('/me', handler);"],
    ['src/presentation/a-routes.ts', "router.use('/me', other);"],
    ['src/presentation/app.ts', "app.get('/me', handler);"],
  ];
  for (const [file, source] of wrong) assert.equal(routeProblems(file, source, table).length, 1, source);
  assert.deepEqual(routeProblems('src/presentation/a-routes.ts', "router.get('/me', handler);", table), []);
});
