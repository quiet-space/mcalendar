import { readFileSync } from 'node:fs';
import pg from 'pg';
import { readConfig } from '../config.ts';

const client = new pg.Client({ connectionString: readConfig(process.env).databaseUrl });

try {
  await client.connect();
  const { rows } = await client.query("SELECT 1 FROM pg_tables WHERE schemaname = 'public' LIMIT 1");
  if (rows.length > 0) {
    console.error('이미 테이블이 있어 적용하지 않았습니다.');
    process.exitCode = 1;
  } else {
    await client.query(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
    console.log('스키마를 적용했습니다.');
  }
} catch (error) {
  console.error(`스키마를 적용하지 못했습니다. code=${(error as { code?: string }).code ?? '-'}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
