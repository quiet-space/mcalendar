import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPassword } from './password-rule.ts';

const short = '8자 이상으로 입력해 주세요.';
const upper = '영문 대문자를 하나 이상 넣어 주세요.';
const lower = '영문 소문자를 하나 이상 넣어 주세요.';
const special = '특수문자를 하나 이상 넣어 주세요.';

test('Q9, Q24 비밀번호가 어긴 규칙을 모두 알려준다', () => {
  const cases: [string, string[]][] = [
    ['Abcdef!g', []],
    ['Abcde!g', [short]],
    ['calendar!', [upper]],
    ['CALENDAR!', [lower]],
    ['Calendar1', [special]],
    ['Calendar 한글', [special]],
    ['Calendar！', [special]],
    ['Abcde!😀', [short]],
    ['', [short, upper, lower, special]],
  ];
  for (const [password, messages] of cases) {
    assert.deepEqual(checkPassword(password), messages.map((message) => ({ field: 'password', message })), password);
  }
});

test('Q24 키보드의 특수문자 32개를 모두 받는다', () => {
  const symbols = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
  assert.equal(symbols.length, 32);
  for (const symbol of symbols) assert.deepEqual(checkPassword(`Calendar${symbol}`), [], symbol);
});
