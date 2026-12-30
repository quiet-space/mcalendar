import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock } from './clock.ts';

test('CN-6, D44 시계는 프로세스의 시간대와 관계없이 한국 표준시다', (t) => {
  const { TZ } = process.env;
  t.after(() => (TZ === undefined ? delete process.env.TZ : (process.env.TZ = TZ)));
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-01T15:00:00Z') });
  for (const zone of ['America/New_York', 'UTC', 'Asia/Seoul']) {
    process.env.TZ = zone;
    assert.equal(clock().toString(), '2027-03-02T00:00:00+09:00[Asia/Seoul]', zone);
  }
});
