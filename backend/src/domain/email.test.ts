import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkEmail, normalizeEmail } from './email.ts';

const format = { field: 'email', message: '이메일 형식이 아닙니다. name@example.com처럼 입력해 주세요.' };
const length = { field: 'email', message: '이메일은 30자 이내로 입력해 주세요.' };

test('CN-13 이메일은 앞뒤 공백을 지우고 소문자로 바꾼다', () => {
  assert.equal(normalizeEmail(' A@X.com '), 'a@x.com');
});

test('FR-01 4번: 형식이 아닌 이메일은 거부한다', () => {
  for (const email of ['a@x.com', 'a.b+c@mail.x.co.kr']) assert.deepEqual(checkEmail(email), [], email);
  for (const email of ['', 'a', '@x.com', 'a@', 'a@test', 'a@x..com', 'a@.com', 'a@x.com.', 'a b@x.com', 'a@b@x.com']) {
    assert.deepEqual(checkEmail(email), [format], email);
  }
});

test('D48, CN-20 이메일은 30자까지이고 이모지도 한 글자로 센다', () => {
  assert.deepEqual(checkEmail(`${'a'.repeat(24)}@x.com`), []);
  assert.deepEqual(checkEmail(`${'a'.repeat(25)}@x.com`), [length]);
  assert.deepEqual(checkEmail(`${'😀'.repeat(24)}@x.com`), []);
  assert.deepEqual(checkEmail('a'.repeat(31)), [format, length]);
});

test('W-05 공유 요청의 이메일은 다른 문구로 알려준다', () => {
  assert.deepEqual(checkEmail('minsu', 'recipientEmail'), [{ field: 'recipientEmail', message: '이메일 형식이 아닙니다. 이메일 전체를 입력해 주세요.' }]);
  assert.deepEqual(checkEmail(`${'a'.repeat(25)}@x.com`, 'recipientEmail'), [{ field: 'recipientEmail', message: length.message }]);
});
