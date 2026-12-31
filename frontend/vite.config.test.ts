import assert from 'node:assert/strict';
import { test } from 'node:test';
import config, { checkApiBaseUrl } from './vite.config.ts';

const format =
  'http:// 또는 https://로 시작하고 끝에 /가 없어야 합니다. 빌드할 때는 localhost가 아니면 https여야 합니다.';
const missing = { name: 'Error', message: `VITE_API_BASE_URL: 값이 없습니다. ${format}` };
// 문구 전체를 비교하므로 받은 값이 섞여 나오면 실패한다
const malformed = { name: 'Error', message: `VITE_API_BASE_URL: ${format}` };

test('OP-16 올바른 주소는 개발 서버와 빌드에서 모두 통과한다', () => {
  for (const value of ['http://localhost:3000', 'https://api.example.com', 'https://example.com/api']) {
    checkApiBaseUrl(value, 'serve');
    checkApiBaseUrl(value, 'build');
  }
});

test('OP-16 localhost가 아닌 http 주소는 빌드에서만 거부한다', () => {
  for (const value of ['http://192.168.0.10:3000', 'http://api.example.com', 'http://localhost.example.com']) {
    checkApiBaseUrl(value, 'serve');
    assert.throws(() => checkApiBaseUrl(value, 'build'), malformed, value);
  }
});

test('OP-16 값이 없으면 없다고 알리고 멈춘다', () => {
  for (const value of [undefined, '']) {
    assert.throws(() => checkApiBaseUrl(value, 'serve'), missing);
    assert.throws(() => checkApiBaseUrl(value, 'build'), missing);
  }
});

test('OP-16 형식이 틀리면 이유를 알리고, 받은 값은 드러내지 않는다', () => {
  const wrong = [
    'http://localhost:3000/',
    'https://example.com/api/',
    'localhost:3000',
    'api.example.com',
    '/api',
    'ftp://a.com',
    'https://a.com?x=1',
    'https://a.com#x',
    'https://u:p@a.com',
    ' https://a.com',
  ];
  for (const value of wrong) {
    assert.throws(() => checkApiBaseUrl(value, 'serve'), malformed, value);
    assert.throws(() => checkApiBaseUrl(value, 'build'), malformed, value);
  }
});

test('OP-16 Vite 설정이 환경 변수를 확인해 틀리면 빌드를 멈춘다', (t) => {
  const before = process.env.VITE_API_BASE_URL;
  t.after(() => {
    if (before === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = before;
  });
  process.env.VITE_API_BASE_URL = 'http://api.example.com';
  assert.throws(() => config({ command: 'build', mode: 'production' }), malformed);
  assert.doesNotThrow(() => config({ command: 'serve', mode: 'development' }));
});
