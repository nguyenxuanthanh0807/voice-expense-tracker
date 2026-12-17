// =====================================================
// TEST LOG-ARCHIVE — lập kế hoạch archive NHẬT KÝ
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { planLogArchive } = require('../src/log-archive');

test('planLogArchive — giữ N dòng mới nhất, gộp range dòng cũ', () => {
  const rows = [
    ['1/12', 'a', 'A', 'ghi'],
    ['2/12', 'b', 'B', 'ghi'],
    [],
    ['3/12', 'c', 'C', 'ghi'],
    ['4/12', 'd', 'D', 'ghi']
  ];
  const plan = planLogArchive(rows, 2);
  assert.strictEqual(plan.count, 2);
  assert.strictEqual(plan.archiveRows.length, 2);
  assert.strictEqual(plan.keepRows.length, 2);
  assert.strictEqual(plan.keepRows[0][0], '3/12');
  assert.deepStrictEqual(plan.clearRanges, ['A2:K3']);
});

test('planLogArchive — chưa vượt ngưỡng thì không archive', () => {
  const plan = planLogArchive([['1/12'], ['2/12']], 10);
  assert.strictEqual(plan.count, 0);
  assert.deepStrictEqual(plan.clearRanges, []);
});
