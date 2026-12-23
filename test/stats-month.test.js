// =====================================================
// TEST STATS MONTH — chọn tháng mặc định khi đổi Sheet
//
// Lỗi thực tế: trang Thống kê mở tab THÁNG 1-2027 nên ô Tháng = 2027-01;
// đổi sang tab DU LỊCH ĐÀ LẠT (không có tháng trong tên) thì ô Tháng vẫn
// kẹt ở 2027-01 → hiện 0 đ dù dữ liệu nằm ở tháng 12/2026.
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const core = require('../public/js/stats-core.js');

function stubDom(inputValue) {
  const input = { value: inputValue };
  const sheetSelect = { value: '900' };
  global.document = {
    getElementById: id => (id === 'monthInput' ? input
      : (id === 'sheetSelect' ? sheetSelect : null))
  };
  return { input, sheetSelect };
}

test('syncMonthToSheet — tab du lịch không có tháng thì lấy latestMonth', () => {
  const { input } = stubDom('2027-01');
  core.state.sheets = [{ sheetId: 900, title: 'DU LỊCH ĐÀ LẠT', month: null }];
  core.state.latestMonth = '2026-12';
  core.syncMonthToSheet(true);
  assert.strictEqual(input.value, '2026-12');
});

test('syncMonthToSheet — tab tháng vẫn ưu tiên tháng của tab', () => {
  const { input } = stubDom('2026-12');
  core.state.sheets = [{ sheetId: 900, title: 'THÁNG 1-2027', month: '2027-01' }];
  core.state.latestMonth = '2026-12';
  core.syncMonthToSheet(true);
  assert.strictEqual(input.value, '2027-01');
});

test('syncMonthToSheet — tab du lịch không có dữ liệu thì giữ tháng hiện tại', () => {
  const { input } = stubDom('2027-01');
  core.state.sheets = [{ sheetId: 900, title: 'DU LỊCH TRỐNG', month: null }];
  core.state.latestMonth = '';
  core.syncMonthToSheet(true);
  assert.strictEqual(input.value, '2027-01');
});
