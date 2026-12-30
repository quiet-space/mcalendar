// 시나리오 시험용 서버. 실제 main.ts를 전용 데이터베이스와 정해진 시각으로 실행한다
//   node server.mjs create | drop
//   node server.mjs start <포트> <시각 파일>
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const backend = new URL('../../backend/', import.meta.url);
const pg = createRequire(new URL('package.json', backend))('pg');
const name = 'mcalendar_scenario_test'; // 이 데이터베이스만 만들고 지운다
process.loadEnvFile(new URL('.env', backend));

const urlOf = (database) => Object.assign(new URL(process.env.DATABASE_URL), { pathname: `/${database}` }).href;
async function run(database, ...statements) {
  const client = new pg.Client({ connectionString: urlOf(database) });
  await client.connect();
  try {
    for (const sql of statements) await client.query(sql);
    return client.serverVersion ?? (await client.query('SHOW server_version')).rows[0].server_version;
  } finally {
    await client.end();
  }
}

const [command, port, clockFile] = process.argv.slice(2);
if (command === 'create') {
  await run('postgres', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`, `CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8'`);
  console.log(await run(name, readFileSync(new URL('src/infrastructure/postgres/schema.sql', backend), 'utf8')));
} else if (command === 'drop') {
  await run('postgres', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
} else {
  Object.assign(process.env, { DATABASE_URL: urlOf(name), PORT: port, NODE_ENV: 'test', FRONTEND_ORIGINS: 'http://localhost:5173' });
  Date.now = () => Number(readFileSync(clockFile, 'utf8')); // 서버의 시계(clock.ts)는 Date.now()만 읽는다
  await import(new URL('src/main.ts', backend));
}
