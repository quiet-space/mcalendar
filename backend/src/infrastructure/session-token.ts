import { createHash, randomBytes } from 'node:crypto';
import type { SessionTokens } from '../application/ports.ts';

export const sessionTokens: SessionTokens = {
  create: () => randomBytes(32).toString('base64url'),
  hash: (token) => createHash('sha256').update(token).digest(), // 원래 값은 저장하지 않는다 (OP-3)
};
