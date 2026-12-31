import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path/posix';
import { test } from 'node:test';

function problemsIn(file: string, source: string): string[] {
  const problems: string[] = [];
  for (const [, specifier] of source.matchAll(/\b(?:from|import)\s*\(?\s*['"`]([^'"`]+)['"`]/g)) {
    const target = specifier.startsWith('.') ? join(dirname(file), specifier) : specifier;
    if (/^(\.\.|\/|\w:|file:)/.test(target)) problems.push(`${file}: 프로젝트 밖의 ${specifier} (LY-1)`);
  }
  if (/Temporal\.Now|Date\.now\b|new Date\(\s*\)/.test(source)) problems.push(`${file}: 현재 시각을 직접 읽음 (CN-6)`);
  return problems;
}

test('TQ-8 모든 코드가 구조 규칙을 지킨다', () => {
  const files = globSync(['*.ts', 'src/**/*.{ts,tsx}'], { cwd: import.meta.dirname })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file !== 'structure.test.ts');
  assert.ok(files.includes('src/main.tsx'));
  assert.deepEqual(files.flatMap((file) => problemsIn(file, readFileSync(join(import.meta.dirname, file), 'utf8'))), []);
});

test('LY-1, CN-6 규칙을 어긴 코드를 찾아낸다', () => {
  const wrong: [string, string, string][] = [
    ['src/api.ts', "import type { Event } from '../../backend/src/domain/event.ts';", 'LY-1'],
    ['src/App.tsx', "import '../../backend/a.css';", 'LY-1'],
    ['src/events/dialogs/EventDialog.tsx', "export { x } from '../../../../backend/src/a.ts';", 'LY-1'],
    ['src/api.test.ts', "const x = await import('../../backend/src/a.ts');", 'LY-1'],
    ['src/api.ts', 'const x = await import(`../../backend/src/${name}.ts`);', 'LY-1'],
    ['vite.config.ts', 'import { x } from "../backend/src/a.ts";', 'LY-1'],
    ['src/api.ts', "import x from '/backend/a.ts';", 'LY-1'],
    ['src/api.ts', "import x from 'C:/backend/a.ts';", 'LY-1'],
    ['src/api.ts', "import x from 'file:///C:/backend/a.ts';", 'LY-1'],
    ['src/format.ts', 'const now = Temporal.Now.plainDateISO();', 'CN-6'],
    ['src/format.test.ts', 'const now = Date.now();', 'CN-6'],
    ['src/App.tsx', 'const [now] = useState(Date.now);', 'CN-6'],
    ['src/events/calendar/Calendar.tsx', 'const today = new Date();', 'CN-6'],
    ['vite.config.ts', 'const builtAt = new Date( );', 'CN-6'],
  ];
  for (const [file, source, rule] of wrong) {
    const problems = problemsIn(file, source);
    assert.equal(problems.length, 1, source);
    assert.ok(problems[0].startsWith(`${file}: `) && problems[0].endsWith(`(${rule})`), source);
  }
});

test('LY-1, CN-6 규칙에 맞는 코드는 통과한다', () => {
  const right: [string, string][] = [
    ['src/events/EventsPage.tsx', "import { useState } from 'react';\nimport { api } from '../api.ts';\nimport './events.css';"],
    ['src/events/dialogs/EventDialog.tsx', "const x = await import('../../api.ts');"],
    ['src/api.test.ts', "import { test } from 'node:test';\nimport { api } from './api.ts';"],
    ['vite.config.ts', "import { defineConfig } from 'vite';"],
    ['src/format.ts', 'const date = new Date(value);'],
  ];
  for (const [file, source] of right) assert.deepEqual(problemsIn(file, source), []);
});
