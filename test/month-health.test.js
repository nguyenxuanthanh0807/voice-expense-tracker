// =====================================================
// TEST HEALTH THÁNG — tab tháng hiện tại bị ẩn (chốt sổ)
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');

require('../test-support/env');
process.env.SHEET_GID = process.env.SHEET_GID || '470002712';

const {
  monthTabStatus, monthRolloverWarning, hiddenCurrentMonth
} = require('../src/month-tab');

const PIN = 470002712;

function tab(sheetId, title, index) {
  return { sheetId, title, index: index == null ? sheetId : index };
}

test('monthTabStatus — tab tháng hiện tại ẩn (chốt sổ) + tab tháng mới hơn đang hiện → OK', () => {
  const meta = [
    { ...tab(PIN, 'THÁNG 12', 0), hidden: true },
    tab(900, 'THÁNG 1-2027', 1)
  ];
  const out = monthTabStatus(meta, { todayVN: '22/12/2026' });
  assert.deepStrictEqual(out, { ok: true, expected: '2026-12', closed: true });
});

test('monthTabStatus — tab tháng hiện tại đang hiện → OK, không closed', () => {
  const meta = [
    tab(PIN, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 1)
  ];
  const out = monthTabStatus(meta, { todayVN: '22/12/2026' });
  assert.deepStrictEqual(out, { ok: true, expected: '2026-12' });
});

test('monthTabStatus — thiếu hẳn tab tháng hiện tại → vẫn FAIL', () => {
  const meta = [tab(900, 'THÁNG 1-2027', 0)];
  const out = monthTabStatus(meta, { todayVN: '22/12/2026' });
  assert.deepStrictEqual(out, { ok: false, expected: '2026-12' });
});

test('monthTabStatus — ẩn tháng hiện tại nhưng chỉ còn tab cũ hơn → FAIL', () => {
  const meta = [
    { ...tab(PIN, 'THÁNG 12', 0), hidden: true },
    tab(800, 'THÁNG 11', 1)
  ];
  const out = monthTabStatus(meta, { todayVN: '22/12/2026' });
  assert.deepStrictEqual(out, { ok: false, expected: '2026-12' });
});

test('hiddenCurrentMonth — trả tab tháng hiện tại đang ẩn, bỏ qua nếu đã có tab hiện', () => {
  const meta = [
    tab(900, 'THÁNG 1-2027', 0),
    { ...tab(901, 'THÁNG 2-2027', 1), hidden: true }
  ];
  assert.strictEqual(hiddenCurrentMonth(meta, { todayVN: '1/2/2027' }).sheetId, 901);
  assert.strictEqual(hiddenCurrentMonth([tab(901, 'THÁNG 2-2027', 1)], { todayVN: '1/2/2027' }), null);
  assert.strictEqual(hiddenCurrentMonth(meta, { todayVN: '15/1/2027' }), null);
});

test('monthRolloverWarning — tab tháng hiện tại đã có nhưng đang ẩn → báo ẩn + lệnh unhide', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 1),
    { ...tab(901, 'THÁNG 2-2027', 2), hidden: true }
  ];
  const w = monthRolloverWarning(meta, 900, '1/2/2027');
  assert.match(w, /THÁNG 2-2027/);
  assert.match(w, /đang ẩn/i);
  assert.match(w, /month:unhide/);
  assert.match(w, /THÁNG 1-2027/);
  assert.doesNotMatch(w, /Chưa có tab/);
});
