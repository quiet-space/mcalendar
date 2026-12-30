import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { readConfig } from './config.ts';

const key = execFileSync(process.execPath, [`${import.meta.dirname}/generate-key.ts`], { encoding: 'utf8' }).trim();
const valid = {
  DATABASE_URL: 'postgres://user:db-secret@localhost:5432/mcalendar',
  PORT: '3000',
  NODE_ENV: 'development',
  FRONTEND_ORIGINS: 'http://localhost:5173, http://localhost:5174',
  JWT_PRIVATE_KEY: key,
  ACCESS_TOKEN_TTL_MINUTES: '10',
  REFRESH_TOKEN_TTL_DAYS: '30',
};

function problem(change: Record<string, string | undefined>): string {
  try {
    readConfig({ ...valid, ...change });
  } catch (error) {
    return (error as Error).message;
  }
  return '';
}

test('generate-key의 출력을 넣은 올바른 설정을 읽는다', () => {
  const config = readConfig(valid);
  assert.deepEqual(config.frontendOrigins, ['http://localhost:5173', 'http://localhost:5174']);
  assert.equal(config.port, 3000);
  assert.equal(config.jwtPrivateKey.type, 'private');
});

test('OP-16 환경 변수가 하나라도 없으면 그 이름을 알리고 멈춘다', () => {
  for (const name of Object.keys(valid)) assert.match(problem({ [name]: undefined }), new RegExp(`${name}: 값이 없습니다`));
});

test('OP-16 형식이 틀리면 이유를 알리고, 값은 드러내지 않는다', () => {
  const otherCurve = generateKeyPairSync('ec', { namedCurve: 'P-384' }).privateKey;
  const wrong: [string, string][] = [
    ['DATABASE_URL', 'mysql://user:leaked-value@localhost/mcalendar'],
    ['DATABASE_URL', 'postgres://user:leaked-value@localhost'],
    ['PORT', '3000a'],
    ['PORT', '0'],
    ['NODE_ENV', 'staging'],
    ['FRONTEND_ORIGINS', 'http://localhost:5173/'],
    ['FRONTEND_ORIGINS', 'http://localhost:5173,*'],
    ['JWT_PRIVATE_KEY', 'leaked-value'],
    ['JWT_PRIVATE_KEY', otherCurve.export({ format: 'der', type: 'pkcs8' }).toString('base64')],
    ['ACCESS_TOKEN_TTL_MINUTES', '0'],
    ['ACCESS_TOKEN_TTL_MINUTES', '1.5'],
    ['REFRESH_TOKEN_TTL_DAYS', '401'],
  ];
  for (const [name, value] of wrong) {
    const message = problem({ [name]: value });
    assert.match(message, new RegExp(`^${name}: `, 'm'), `${name}=${value}`);
    if (value.length > 10) assert.ok(!message.includes(value));
    assert.doesNotMatch(message, /leaked-value|db-secret/);
  }
});

test('production이면 http 출처를 거부한다', () => {
  assert.match(problem({ NODE_ENV: 'production' }), /FRONTEND_ORIGINS/);
  assert.equal(problem({ NODE_ENV: 'production', FRONTEND_ORIGINS: 'https://app.example.com' }), '');
});

test('액세스 토큰의 기간은 세션의 기간보다 짧아야 한다', () => {
  assert.match(problem({ ACCESS_TOKEN_TTL_MINUTES: '1440', REFRESH_TOKEN_TTL_DAYS: '1' }), /짧아야/);
  assert.equal(problem({ ACCESS_TOKEN_TTL_MINUTES: '1439', REFRESH_TOKEN_TTL_DAYS: '1' }), '');
});
