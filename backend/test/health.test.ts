import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { after, test } from 'node:test';
import { createPool } from '../src/infrastructure/postgres/db.ts';
import { captureLogs, databaseUrl, pool, startServer } from './setup.ts';

after(() => pool.end());

test('GET /health: 데이터베이스에 접속할 수 없으면 503이고, 접속 정보를 남기지 않는다', async (t) => {
  const logs = captureLogs(t);
  const database = createPool(databaseUrl('no_such_database_test'));
  const server = await startServer({ database });
  t.after(async () => { await server.close(); await database.end(); });
  const { status, body } = await server.request('GET', '/health');
  assert.equal(status, 503);
  assert.deepEqual(body, { status: 'error', database: 'error' });
  assert.ok(logs.includes('database health check failed code=3D000'));
  assert.ok(!logs.join('\n').includes('no_such_database_test'));
});

test('GET /health: 데이터베이스가 응답 없이 멈춰도 503으로 답한다', { timeout: 15_000 }, async (t) => {
  const sockets: Socket[] = [];
  const silent = createServer((socket) => { sockets.push(socket.on('error', () => {})); }).listen(0, '127.0.0.1');
  await once(silent, 'listening');
  const database = createPool(`postgres://user@127.0.0.1:${(silent.address() as AddressInfo).port}/silent`);
  const server = await startServer({ database });
  t.after(async () => {
    await server.close();
    for (const socket of sockets) socket.destroy();
    silent.close();
    await database.end();
  });
  const { status, body } = await server.request('GET', '/health');
  assert.equal(status, 503);
  assert.deepEqual(body, { status: 'error', database: 'error' });
});
