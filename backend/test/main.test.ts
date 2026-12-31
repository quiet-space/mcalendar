import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pool, testDatabaseUrl } from './setup.ts';

after(() => pool.end());

async function freePort(): Promise<number> {
  const server = createServer().listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

const start = (port: number, env: Record<string, string> = {}) => spawn(process.execPath, [join(import.meta.dirname, '../src/main.ts')], {
  env: { ...process.env, DATABASE_URL: testDatabaseUrl, PORT: String(port), ...env },
});

test('BE-03 main.ts로 서버가 뜨고, 같은 포트로 또 띄우면 오류로 끝난다', { timeout: 30_000 }, async (t) => {
  const port = await freePort();
  const server = start(port);
  t.after(() => server.kill());
  const [output] = await once(server.stdout, 'data');
  assert.match(String(output), new RegExp(`^http://localhost:${port}에서 실행 중입니다\\.`));

  assert.equal((await fetch(`http://localhost:${port}/health`)).status, 200);
  const unknown = await fetch(`http://localhost:${port}/nothing`);
  assert.equal(unknown.status, 401);
  assert.equal((await unknown.json() as { code: string }).code, 'loginRequired');
  const broken = await fetch(`http://localhost:${port}/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  assert.equal(broken.status, 400);
  assert.equal((await broken.json() as { code: string }).code, 'invalidInput');

  const [code] = await once(start(port), 'exit');
  assert.notEqual(code, 0);
});

for (const { nodeEnv, origins, docs, login } of [
  { nodeEnv: 'development', origins: 'http://localhost:5173', docs: 200, login: 400 },
  { nodeEnv: 'production', origins: 'https://app.example.com', docs: 401, login: 403 },
]) {
  test(`Swagger UI와 그 출처의 로그인: ${nodeEnv}`, { timeout: 30_000 }, async (t) => {
    const port = await freePort();
    const server = start(port, { NODE_ENV: nodeEnv, FRONTEND_ORIGINS: origins });
    t.after(() => server.kill());
    await once(server.stdout, 'data');
    const url = `http://localhost:${port}`;

    for (const path of ['/docs', '/docs/swagger.yaml']) assert.equal((await fetch(url + path)).status, docs, path);
    const response = await fetch(`${url}/login`, {
      method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'nobody@example.com', password: 'x' }),
    });
    assert.equal(response.status, login);
  });
}
