import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { PasswordHasher } from '../application/ports.ts';

const derive = promisify(argon2); // 서버를 막지 않는다 (OP-6)
const encode = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');
// 저장한 매개변수로 다시 계산하므로 값을 바꿔도 기존 비밀번호가 동작한다
const format = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]{22,})\$([A-Za-z0-9+/]{43,})$/;

export const passwordHasher: PasswordHasher = {
  async hash(password) {
    const salt = randomBytes(16);
    const hash = await derive('argon2id', { message: password, nonce: salt, memory: 19456, passes: 2, parallelism: 1, tagLength: 32 });
    return `$argon2id$v=19$m=19456,t=2,p=1$${encode(salt)}$${encode(hash)}`;
  },

  async verify(password, hash) {
    const match = hash.match(format);
    if (!match) return false;
    const [, memory, passes, parallelism, salt, key] = match;
    const expected = Buffer.from(key!, 'base64');
    const actual = await derive('argon2id', {
      message: password, nonce: Buffer.from(salt!, 'base64'), tagLength: expected.length,
      memory: Number(memory), passes: Number(passes), parallelism: Number(parallelism),
    });
    return timingSafeEqual(actual, expected);
  },
};
