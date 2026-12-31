import { createAuthUseCases } from './application/auth.ts';
import { createCategoryUseCases } from './application/categories.ts';
import { createEventUseCases } from './application/events.ts';
import { createShareUseCases } from './application/shares.ts';
import { createAccessTokens } from './infrastructure/access-token.ts';
import { clock } from './infrastructure/clock.ts';
import { readConfig } from './infrastructure/config.ts';
import { passwordHasher } from './infrastructure/password-hasher.ts';
import { createDatabaseCheck, createPool, createRepositories, createTransaction } from './infrastructure/postgres/db.ts';
import { sessionTokens } from './infrastructure/session-token.ts';
import { createApp } from './presentation/app.ts';

const config = readConfig(process.env);
const pool = createPool(config.databaseUrl);
const deps = { ...createRepositories(pool), transaction: createTransaction(pool), clock };
const auth = createAuthUseCases({
  ...deps,
  passwordHasher,
  sessionTokens,
  accessTokens: createAccessTokens(config.jwtPrivateKey),
  accessTokenTtlMinutes: config.accessTokenTtlMinutes,
  refreshTokenTtlDays: config.refreshTokenTtlDays,
});
const development = config.nodeEnv === 'development';
const app = createApp({
  auth,
  categories: createCategoryUseCases(deps),
  events: createEventUseCases(deps),
  shares: createShareUseCases(deps),
  checkDatabase: createDatabaseCheck(pool),
  clock,
  // Swagger UI에서 보낸 로그인도 출처 확인(OP-5)을 통과하게 한다
  frontendOrigins: development ? [...config.frontendOrigins, `http://localhost:${config.port}`] : config.frontendOrigins,
  secureCookie: config.nodeEnv === 'production',
  apiDocs: development,
});

app.listen(config.port, (error) => {
  if (error) throw error; // Express 5는 포트 충돌을 여기로 넘긴다
  console.log(`http://localhost:${config.port}에서 실행 중입니다.`);
  if (development) console.log(`API 문서: http://localhost:${config.port}/docs`);
});
