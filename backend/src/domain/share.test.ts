import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkReason } from './share.ts';

test('Q12 사유는 비울 수 없고 200자까지다', () => {
  for (const reason of ['가', '가'.repeat(200), '😀'.repeat(200)]) assert.deepEqual(checkReason(reason), []);
  for (const reason of ['', ' \n\t ', '\u0085']) {
    assert.deepEqual(checkReason(reason), [{ field: 'reason', message: '사유를 입력해 주세요.' }]);
  }
  assert.deepEqual(checkReason('가'.repeat(201)), [{ field: 'reason', message: '사유를 200자 이내로 줄여 주세요.' }]);
});
