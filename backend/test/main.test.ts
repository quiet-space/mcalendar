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

const start = (port: number) => spawn(process.execPath, [join(import.meta.dirname, '../src/main.ts')], {
  env: { ...process.env, DATABASE_URL: testDatabaseUrl, PORT: String(port) },
});

test('BE-03 main.ts로 서버가 뜨고, 같은 포트로 또 띄우면 오류로 끝난다', { timeout: 30_000 }, async (t) => {
  const port = await freePort();
  const server = start(port);
  t.after(() => server.kill());
  const [output] = await once(server.stdout, 'data');
  assert.equal(String(output).trim(), `http://localhost:${port}에서 실행 중입니다.`);

  const unknown = await fetch(`http://localhost:${port}/nothing`);
  assert.equal(unknown.status, 401);
  assert.equal((await unknown.json() as { code: string }).code, 'loginRequired');
  const broken = await fetch(`http://localhost:${port}/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  assert.equal(broken.status, 400);
  assert.equal((await broken.json() as { code: string }).code, 'invalidInput');

  const [code] = await once(start(port), 'exit');
  assert.notEqual(code, 0);
});
