import assert from 'node:assert/strict';
import { test } from 'node:test';
import { passwordHasher } from './password-hasher.ts';

test('OP-6 같은 비밀번호도 해시가 매번 다르고, 맞는 비밀번호만 통과한다', async () => {
  const [first, second] = await Promise.all([passwordHasher.hash('Calendar!'), passwordHasher.hash('Calendar!')]);
  assert.match(first, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
  assert.notEqual(first, second);
  assert.equal(await passwordHasher.verify('Calendar!', first), true);
  assert.equal(await passwordHasher.verify('Calendar?', first), false);
});

test('해시 형식이 아닌 값은 오류 없이 거부한다', async () => {
  for (const hash of ['!', '', '$argon2id$v=19$m=19456,t=2,p=1$$']) assert.equal(await passwordHasher.verify('Calendar!', hash), false, hash);
});
