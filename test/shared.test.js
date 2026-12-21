const test = require('node:test');
const assert = require('node:assert');

const sharedWeek = require('../shared/week');
const sharedFormat = require('../shared/format');
const serverWeek = require('../src/week-labels');

test('shared/week — server dùng chung đúng module với browser', () => {
  assert.strictEqual(serverWeek, sharedWeek);
  assert.strictEqual(typeof sharedWeek.weekOfDay, 'function');
  assert.strictEqual(typeof sharedWeek.weekRanges, 'function');
  assert.strictEqual(typeof sharedWeek.weekOwner, 'function');
  assert.strictEqual(typeof sharedWeek.inferYear, 'function');
});

test('shared/week — mẫu nhận diện bảng/nhãn dùng chung', () => {
  assert.ok(sharedWeek.WEEK_TABLE_RE.test('Tổng chi tuần 01'));
  assert.ok(sharedWeek.ANH_TABLE_RE.test('Tiền chi của anh'));
  assert.ok(sharedWeek.INCOME_TABLE_RE.test('Tổng thu chạy ship'));
  assert.ok(sharedWeek.WEEK_HEADING_RE.test('Tuần 01/12-06/12'));
  assert.ok(sharedWeek.EMPTY_LABEL_RE.test('Dự phòng'));
  assert.ok(!sharedWeek.WEEK_TABLE_RE.test('Tổng thu chạy ship'));
});

test('shared/format — định dạng số/tiền kiểu VN', () => {
  assert.strictEqual(sharedFormat.formatNumber(125000), '125.000');
  assert.strictEqual(sharedFormat.formatNumber('abc'), '0');
  assert.strictEqual(sharedFormat.formatVND(50000), '50.000 đ');
  assert.strictEqual(sharedFormat.formatVND(0), '0 đ');
  assert.strictEqual(sharedFormat.formatVND(null), '');
  assert.strictEqual(sharedFormat.formatVND(undefined), '');
});

test('vercel.json — includeFiles có shared/ để deploy không thiếu module', () => {
  const vc = require('../vercel.json');
  const inc = (vc.builds[0].config && vc.builds[0].config.includeFiles) || [];
  assert.ok(inc.includes('shared/**'), 'includeFiles phải có shared/**');
  assert.ok(inc.includes('views/**'));
  assert.ok(inc.includes('public/**'));
});
