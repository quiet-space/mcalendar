import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCategoryName, checkDisplayName, normalizeCategoryName } from './category.ts';

test('D46, D48 카테고리 이름은 앞뒤 공백만 지우고 대소문자는 그대로 둔다', () => {
  assert.equal(normalizeCategoryName('  Work 업무 '), 'Work 업무');
});

test('D48, CN-20 카테고리 이름과 표시 이름은 1~10자이고 이모지도 한 글자로 센다', () => {
  const rules = [
    { check: checkCategoryName, field: 'name', label: '카테고리 이름' },
    { check: checkDisplayName, field: 'displayName', label: '표시 이름' },
  ];
  for (const { check, field, label } of rules) {
    for (const text of ['가', '가'.repeat(10), '😀'.repeat(10)]) assert.deepEqual(check(text), [], text);
    for (const text of ['가'.repeat(11), '😀'.repeat(11)]) {
      assert.deepEqual(check(text), [{ field, message: `${label}은 10자 이내로 입력해 주세요.` }], text);
    }
    // 뒤의 두 글자는 PostgreSQL만 공백으로 본다. 통과시키면 CHECK에 걸려 500이 된다
    for (const text of ['', '   ', '\u0085', '\u180e']) {
      assert.deepEqual(check(text), [{ field, message: `${label}을 입력해 주세요.` }], JSON.stringify(text));
    }
  }
});
