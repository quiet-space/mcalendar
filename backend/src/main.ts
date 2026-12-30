import { createAuthUseCases } from './application/auth.ts';
import { createAccessTokens } from './infrastructure/access-token.ts';
import { clock } from './infrastructure/clock.ts';
import { readConfig } from './infrastructure/config.ts';
import { passwordHasher } from './infrastructure/password-hasher.ts';
import { createPool, createTransaction } from './infrastructure/postgres/db.ts';
import { createUserRepository } from './infrastructure/postgres/user-repository.ts';
import { sessionTokens } from './infrastructure/session-token.ts';
import { createApp } from './presentation/app.ts';

const config = readConfig(process.env);
const pool = createPool(config.databaseUrl);
const auth = createAuthUseCases({
  users: createUserRepository(pool),
  transaction: createTransaction(pool),
  clock,
  passwordHasher,
  sessionTokens,
  accessTokens: createAccessTokens(config.jwtPrivateKey),
  accessTokenTtlMinutes: config.accessTokenTtlMinutes,
  refreshTokenTtlDays: config.refreshTokenTtlDays,
});
const app = createApp({ auth, clock, frontendOrigins: config.frontendOrigins, secureCookie: config.nodeEnv === 'production' });

app.listen(config.port, (error) => {
  if (error) throw error; // Express 5는 포트 충돌을 여기로 넘긴다
  console.log(`http://localhost:${config.port}에서 실행 중입니다.`);
});
