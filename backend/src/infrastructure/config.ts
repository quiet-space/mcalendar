import { createPrivateKey, type KeyObject } from 'node:crypto';

export type Config = {
  databaseUrl: string;
  port: number;
  nodeEnv: 'development' | 'test' | 'production';
  frontendOrigins: string[];
  jwtPrivateKey: KeyObject;
  accessTokenTtlMinutes: number;
  refreshTokenTtlDays: number;
};

// 오류에는 항목 이름과 이유만 담는다. 값은 비밀일 수 있어 넣지 않는다 (OP-16)
export function readConfig(env: Record<string, string | undefined>): Config {
  const problems: string[] = [];

  function read<T>(name: string, rule: string, parse: (value: string) => T | undefined): T {
    const value = env[name];
    const parsed = value ? parse(value) : undefined;
    if (parsed === undefined) problems.push(`${name}: ${value ? rule : `값이 없습니다. ${rule}`}`);
    return parsed as T;
  }

  const nodeEnv = read('NODE_ENV', 'development, test, production 중 하나여야 합니다.', (value) =>
    value === 'development' || value === 'test' || value === 'production' ? value : undefined);
  const config: Config = {
    nodeEnv,
    databaseUrl: read('DATABASE_URL', 'postgres://로 시작하고 데이터베이스 이름이 있어야 합니다.', parseDatabaseUrl),
    port: read('PORT', '1~65535의 정수여야 합니다.', (value) => parseInteger(value, 1, 65535)),
    frontendOrigins: read(
      'FRONTEND_ORIGINS',
      '출처를 쉼표로 구분해 적습니다. 경로와 끝의 /는 넣지 않고, production이면 모두 https여야 합니다.',
      (value) => parseOrigins(value, nodeEnv === 'production'),
    ),
    jwtPrivateKey: read('JWT_PRIVATE_KEY', 'npm run generate-key로 만든 P-256 비밀 키여야 합니다.', parsePrivateKey),
    accessTokenTtlMinutes: read('ACCESS_TOKEN_TTL_MINUTES', '1 이상의 정수(분)여야 합니다.', (value) =>
      parseInteger(value, 1, Number.MAX_SAFE_INTEGER)),
    refreshTokenTtlDays: read('REFRESH_TOKEN_TTL_DAYS', '1~400의 정수(일)여야 합니다.', (value) =>
      parseInteger(value, 1, 400)),
  };

  if (config.accessTokenTtlMinutes >= config.refreshTokenTtlDays * 24 * 60) {
    problems.push('ACCESS_TOKEN_TTL_MINUTES: REFRESH_TOKEN_TTL_DAYS의 기간보다 짧아야 합니다.');
  }
  if (problems.length > 0) throw new Error(`환경 변수를 확인해 주세요.\n${problems.join('\n')}`);
  return config;
}

function parseInteger(value: string, min: number, max: number): number | undefined {
  const number = Number(value);
  return /^\d+$/.test(value) && number >= min && number <= max ? number : undefined;
}

function parseDatabaseUrl(value: string): string | undefined {
  const url = URL.parse(value);
  return url && /^postgres(ql)?:$/.test(url.protocol) && url.pathname.length > 1 ? value : undefined;
}

function parseOrigins(value: string, httpsOnly: boolean): string[] | undefined {
  const origins = value.split(',').map((origin) => origin.trim());
  const valid = origins.every((origin) => {
    const url = URL.parse(origin);
    return url?.origin === origin && (url.protocol === 'https:' || (url.protocol === 'http:' && !httpsOnly));
  });
  return valid ? origins : undefined;
}

function parsePrivateKey(value: string): KeyObject | undefined {
  try {
    const key = createPrivateKey({ key: Buffer.from(value, 'base64'), format: 'der', type: 'pkcs8' });
    return key.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? key : undefined;
  } catch {
    return undefined;
  }
}
