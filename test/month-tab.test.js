const test = require('node:test');
const assert = require('node:assert');

require('../test-support/env');
process.env.SHEET_GID = process.env.SHEET_GID || '470002712';

const {
  parseMonthTab, tabMonthOfTitle, monthOfDate, monthLabel, isNewer, monthAutoEnabled,
  resolveMonthTab, defaultSheetId, resolveSheetId, sortSheetsForPicker, monthKeyOfTitle,
  monthMismatch, monthRolloverWarning, entryDateParts
} = require('../src/month-tab');

const PIN = 470002712;

function tab(sheetId, title, index) {
  return { sheetId, title, index: index == null ? sheetId : index };
}

test('parseMonthTab — nhận tab tháng có/không có năm, bỏ qua tab khác', () => {
  assert.deepStrictEqual(parseMonthTab('THÁNG 12'), { month: 12, year: null, plain: true });
  assert.deepStrictEqual(parseMonthTab('Tháng 01-2027'), { month: 1, year: 2027, plain: false });
  assert.deepStrictEqual(parseMonthTab('Tháng 01.2027'), { month: 1, year: 2027, plain: false });
  assert.deepStrictEqual(parseMonthTab('thang 1-2027'), { month: 1, year: 2027, plain: false });
  assert.strictEqual(parseMonthTab('Bản sao của THÁNG 12'), null);
  assert.strictEqual(parseMonthTab('TỔNG KẾT'), null);
  assert.strictEqual(parseMonthTab('THÁNG 13'), null);
  assert.strictEqual(parseMonthTab(''), null);
});

test('tabMonthOfTitle — nhận cả tab copy/staging', () => {
  assert.deepStrictEqual(tabMonthOfTitle('THÁNG 12-2026'), { month: 12, year: 2026 });
  assert.deepStrictEqual(tabMonthOfTitle('Bản sao của THÁNG 12'), { month: 12, year: null });
  assert.deepStrictEqual(tabMonthOfTitle('Bản sao của THÁNG 1-2027'), { month: 1, year: 2027 });
  assert.strictEqual(tabMonthOfTitle('DU LỊCH ĐÀ LẠT'), null);
  assert.strictEqual(tabMonthOfTitle('TỔNG KẾT'), null);
});

test('monthKeyOfTitle — lấy YYYY-MM, kể cả tab không ghi năm', () => {
  assert.strictEqual(monthKeyOfTitle('THÁNG 1-2027'), '2027-01');
  assert.strictEqual(monthKeyOfTitle('Bản sao của THÁNG 1-2027'), '2027-01');
  assert.strictEqual(monthKeyOfTitle('Bản sao của THÁNG 12', '14/12/2026'), '2026-12');
  assert.strictEqual(monthKeyOfTitle('THÁNG 12', '14/12/2026'), '2026-12');
  assert.strictEqual(monthKeyOfTitle('DU LỊCH ĐÀ LẠT', '14/12/2026'), null);
});

test('monthOfDate — đọc tháng/năm từ ngày giờ kiểu VN và ISO', () => {
  assert.deepStrictEqual(monthOfDate('1/1/2027 10:00'), { month: 1, year: 2027 });
  assert.deepStrictEqual(monthOfDate('14/12/2026'), { month: 12, year: 2026 });
  assert.deepStrictEqual(monthOfDate('1/1 10:00'), { month: 1, year: null });
  assert.deepStrictEqual(monthOfDate('2027-01-05'), { month: 1, year: 2027 });
  assert.strictEqual(monthOfDate('mì cay'), null);
  assert.deepStrictEqual(monthOfDate('31/2/2027'), { month: 2, year: 2027 });
});

test('monthLabel / isNewer', () => {
  assert.strictEqual(monthLabel({ month: 12, year: 2026 }), 'Tháng 12/2026');
  assert.strictEqual(monthLabel({ month: 1, year: null }), 'Tháng 1');
  assert.ok(isNewer({ month: 1, year: 2027 }, { month: 12, year: 2026 }));
  assert.ok(!isNewer({ month: 12, year: 2026 }, { month: 1, year: 2027 }));
  assert.ok(isNewer({ month: 2, year: 2027 }, { month: 1, year: 2027 }));
});

test('monthAutoEnabled — mặc định bật, tắt bằng 0/false/off', () => {
  assert.strictEqual(monthAutoEnabled({}), true);
  assert.strictEqual(monthAutoEnabled({ AUTO_MONTH_TAB: '0' }), false);
  assert.strictEqual(monthAutoEnabled({ AUTO_MONTH_TAB: 'false' }), false);
  assert.strictEqual(monthAutoEnabled({ AUTO_MONTH_TAB: 'off' }), false);
  assert.strictEqual(monthAutoEnabled({ AUTO_MONTH_TAB: 'true' }), true);
});

test('resolveMonthTab — staging copy giữ pin, không nhảy sang tab thật', () => {
  const meta = [
    tab(PIN, 'Bản sao của THÁNG 12', 1),
    tab(1194278633, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 2)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: PIN, todayVN: '1/1/2027' });
  assert.strictEqual(out.sheetId, PIN);
});

test('resolveMonthTab — hôm nay tháng 12 vẫn mở tab tháng 12', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 2)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: 1194278633, todayVN: '14/12/2026' });
  assert.strictEqual(out.sheetId, 1194278633);
});

test('resolveMonthTab — sang tháng mới tự mở tab THÁNG 1-2027', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 2)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: 1194278633, todayVN: '1/1/2027' });
  assert.strictEqual(out.sheetId, 900);
});

test('resolveMonthTab — chưa tạo tab tháng mới thì giữ tab cũ', () => {
  const meta = [tab(1194278633, 'THÁNG 12', 0)];
  const out = resolveMonthTab(meta, { pinnedGid: 1194278633, todayVN: '1/1/2027' });
  assert.strictEqual(out.sheetId, 1194278633);
});

test('resolveMonthTab — pin sớm tháng sau thì không bị kéo về tháng cũ', () => {
  const meta = [
    tab(800, 'THÁNG 12-2026', 0),
    tab(900, 'THÁNG 1-2027', 1)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: 900, todayVN: '14/12/2026' });
  assert.strictEqual(out.sheetId, 900);
});

test('resolveMonthTab — tháng sau nữa tự nhảy tiếp', () => {
  const meta = [
    tab(900, 'THÁNG 1-2027', 0),
    tab(901, 'THÁNG 2-2027', 1)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: 900, todayVN: '1/2/2027' });
  assert.strictEqual(out.sheetId, 901);
});

test('resolveMonthTab — tháng 12/2027 sang THÁNG 12-2027 (không kẹt tab cũ)', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(777, 'THÁNG 12-2027', 1)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: 1194278633, todayVN: '1/12/2027' });
  assert.strictEqual(out.sheetId, 777);
});

test('resolveMonthTab — chưa có tab tháng mới thì ở lại tab mới nhất', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 1)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: 1194278633, todayVN: '1/2/2027' });
  assert.strictEqual(out.sheetId, 900, 'giữ tháng 1 thay vì nhảy về tháng 12');
});

test('resolveMonthTab — pin sớm tháng tương lai vẫn giữ, không nhảy về tab cũ', () => {
  const meta = [
    tab(800, 'THÁNG 12-2026', 0),
    tab(902, 'THÁNG 2-2027', 1)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: 902, todayVN: '14/12/2026' });
  assert.strictEqual(out.sheetId, 902);
});

test('resolveMonthTab — bỏ qua tab tháng cũ không có năm khi có tab có năm', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(800, 'THÁNG 1', 1),
    tab(901, 'THÁNG 1-2027', 2)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: 1194278633, todayVN: '1/1/2027' });
  assert.strictEqual(out.sheetId, 901);
});

test('resolveMonthTab — tắt auto thì luôn giữ pin', () => {
  const meta = [tab(1194278633, 'THÁNG 12', 0), tab(900, 'THÁNG 1-2027', 1)];
  const out = resolveMonthTab(meta, {
    pinnedGid: 1194278633, todayVN: '1/1/2027', enabled: false
  });
  assert.strictEqual(out.sheetId, 1194278633);
});

test('resolveMonthTab — mất tab pin thì chọn tab tháng hiện tại', () => {
  const meta = [tab(900, 'THÁNG 12-2026', 0)];
  const out = resolveMonthTab(meta, { pinnedGid: 123, todayVN: '14/12/2026' });
  assert.strictEqual(out.sheetId, 900);
  assert.strictEqual(defaultSheetId(meta, { pinnedGid: 123, todayVN: '14/12/2026' }), 900);
});

test('resolveMonthTab — tab pin đang ẨN thì không chọn, nhảy sang tab tháng đang hiện', () => {
  const meta = [
    { ...tab(PIN, 'THÁNG 12'), hidden: true },
    tab(900, 'THÁNG 1-2027', 1)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: PIN, todayVN: '14/12/2026' });
  assert.strictEqual(out.sheetId, 900);
});

test('resolveMonthTab — không chọn tab tháng đang ẨN khi tìm tab hiện tại', () => {
  const meta = [
    tab(10, 'THÁNG 11', 0),
    { ...tab(11, 'THÁNG 12-2026', 1), hidden: true },
    tab(12, 'DU LỊCH ĐÀ LẠT', 2)
  ];
  // Tháng 12 chỉ có bản đang ẩn → không được chọn, ở lại THÁNG 11 đang hiện
  const out = resolveMonthTab(meta, { pinnedGid: 10, todayVN: '14/12/2026' });
  assert.strictEqual(out.sheetId, 10);
});

test('resolveSheetId — client gửi gid của tab đang ẨN thì trả -1 (route báo 400)', () => {
  const meta = [
    tab(1, 'THÁNG 12', 0),
    { ...tab(2, 'Bản sao của THÁNG 12', 1), hidden: true }
  ];
  assert.strictEqual(resolveSheetId(1, meta), 1);
  assert.strictEqual(resolveSheetId(2, meta), -1);
  assert.strictEqual(resolveSheetId(999, meta), 999);
});

test('sortSheetsForPicker — tab tháng mới nhất trước, tab khác giữ thứ tự', () => {
  const list = [
    tab(1, 'TỔNG KẾT', 0),
    tab(2, 'THÁNG 12-2026', 1),
    tab(3, 'THÁNG 2-2027', 2),
    tab(4, 'NHẬT KÝ', 3),
    tab(5, 'THÁNG 1-2027', 4)
  ];
  const out = sortSheetsForPicker(list, '14/12/2026').map(x => x.title);
  assert.deepStrictEqual(out, [
    'THÁNG 2-2027', 'THÁNG 1-2027', 'THÁNG 12-2026', 'TỔNG KẾT', 'NHẬT KÝ'
  ]);
});

test('monthMismatch — chặn ghi lệch tháng/năm theo tuần của tháng, bỏ qua tab không phải tab tháng', () => {
  assert.deepStrictEqual(
    monthMismatch('THÁNG 12-2026', '1/1/2027 10:00').tabLabel,
    'Tháng 12/2026'
  );
  assert.strictEqual(monthMismatch('THÁNG 12-2026', '14/12/2026 10:00'), null);
  assert.strictEqual(monthMismatch('THÁNG 1-2027', '1/1/2027'), null);
  // 28-31/12 thuộc tháng 1/2027 tuần 1 (tuần chứa mùng 1)
  assert.strictEqual(monthMismatch('THÁNG 1-2027', '28/12/2026'), null);
  assert.strictEqual(monthMismatch('THÁNG 1-2027', '31/12/2026 09:00'), null);
  const dec28 = monthMismatch('THÁNG 12-2026', '28/12/2026');
  assert.ok(dec28);
  assert.strictEqual(dec28.entryMonth, 1);
  assert.strictEqual(dec28.entryYear, 2027);
  assert.strictEqual(monthMismatch('THÁNG 12-2026', '27/12/2026'), null);
  // Thiếu năm: suy theo tháng của tab (28/12 trong tab tháng 1 = 28/12/2026)
  assert.strictEqual(monthMismatch('THÁNG 1-2027', '28/12'), null);
  assert.ok(monthMismatch('THÁNG 12-2026', '28/12'));
  // Cùng tháng nhưng khác năm
  assert.ok(monthMismatch('THÁNG 1-2027', '1/1/2028'));
  // Tab không có năm → chỉ so tháng
  assert.ok(monthMismatch('THÁNG 12', '1/1/2027'));
  assert.strictEqual(monthMismatch('THÁNG 12', '14/12/2027'), null);
  // Không phải tab tháng / ngày không đọc được
  assert.strictEqual(monthMismatch('Bản sao của THÁNG 12', '1/1/2027'), null);
  assert.strictEqual(monthMismatch('THÁNG 12-2026', 'mì cay'), null);
});

test('monthRolloverWarning — tab tương lai: báo thông tin, không bảo tạo tab', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(850116597, 'THÁNG 3-2027', 1)
  ];
  const w = monthRolloverWarning(meta, 850116597, '15/12/2026');
  assert.match(w, /THÁNG 3-2027/);
  assert.match(w, /Tháng 3\/2027/);
  assert.match(w, /Tháng 12\/2026/);
  assert.match(w, /THÁNG 12/);              // chỉ đường về tab tháng hiện tại
  assert.doesNotMatch(w, /Chưa có tab/);     // không doạ "chưa có tab"
  assert.doesNotMatch(w, /copy tab/);        // không bảo copy/xoá giá trị
});

test('resolveMonthTab — mất tab pin thì mở tab tháng hiện tại (tên không năm)', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(901, 'THÁNG 2-2027', 1)
  ];
  const out = resolveMonthTab(meta, { pinnedGid: 123, todayVN: '15/12/2026' });
  assert.strictEqual(out.sheetId, 1194278633);
});

test('entryDateParts — thiếu năm dùng năm của tab (28/12 trong tab tháng 1 → năm trước)', () => {
  assert.deepStrictEqual(entryDateParts('15/3', 2027), { d: 15, m: 3, y: 2027 });
  assert.deepStrictEqual(entryDateParts('15/3/2026', 2027), { d: 15, m: 3, y: 2026 });
  const jan = { month: 1, year: 2027 };
  assert.deepStrictEqual(entryDateParts('28/12', 2027, jan), { d: 28, m: 12, y: 2026 });
  assert.deepStrictEqual(entryDateParts('5/1', 2027, jan), { d: 5, m: 1, y: 2027 });
  assert.deepStrictEqual(entryDateParts('29/3', 2027, { month: 4, year: 2027 }), { d: 29, m: 3, y: 2027 });
  // Không truyền năm tab → vẫn lấy năm hôm nay (giờ VN)
  const noYear = entryDateParts('15/3');
  assert.ok(noYear && noYear.y >= 2000);
  // Ngày không đọc được → null
  assert.strictEqual(entryDateParts('mì cay', 2027), null);
});

test('resolveMonthTab — từ 28/12 tự mở tab THÁNG 1-2027; 27/12 vẫn tab tháng 12', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 1)
  ];
  assert.strictEqual(
    resolveMonthTab(meta, { pinnedGid: 1194278633, todayVN: '27/12/2026' }).sheetId,
    1194278633
  );
  assert.strictEqual(
    resolveMonthTab(meta, { pinnedGid: 1194278633, todayVN: '28/12/2026' }).sheetId,
    900
  );
  assert.strictEqual(
    resolveMonthTab(meta, { pinnedGid: 1194278633, todayVN: '3/1/2027' }).sheetId,
    900
  );
});

test('monthRolloverWarning — 28/12 báo chuyển sang tab tháng 1', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 1)
  ];
  const w = monthRolloverWarning(meta, 1194278633, '28/12/2026');
  assert.match(w, /THÁNG 1-2027/);
  assert.match(w, /Tháng 1\/2027/);
  const noJan = monthRolloverWarning([tab(1194278633, 'THÁNG 12', 0)], 1194278633, '28/12/2026');
  assert.match(noJan, /Chưa có tab Tháng 1\/2027/);
});

test('monthRolloverWarning — chỉ nhắc khi tab đúng quy ước và lệch/thiếu', () => {
  const meta = [
    tab(1194278633, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 1)
  ];
  // Đúng tháng → không nhắc
  assert.strictEqual(monthRolloverWarning(meta, 1194278633, '14/12/2026'), null);
  // Lệch tháng → nhắc
  assert.match(monthRolloverWarning(meta, 1194278633, '1/1/2027'), /1-2027/);
  // Thiếu tab tháng mới → nhắc tạo
  assert.match(monthRolloverWarning([tab(1194278633, 'THÁNG 12', 0)], 1194278633, '1/1/2027'),
    /Chưa có tab Tháng 1\/2027/);
  // Tab staging → không nhắc
  assert.strictEqual(
    monthRolloverWarning([tab(PIN, 'Bản sao của THÁNG 12', 1)], PIN, '1/1/2027'),
    null
  );
  // Đang ở tháng 1, chưa có tháng 2 → nhắc tạo tab mới, vẫn chỉ đúng tab đang mở
  const w = monthRolloverWarning([
    tab(1194278633, 'THÁNG 12', 0),
    tab(900, 'THÁNG 1-2027', 1)
  ], 900, '1/2/2027');
  assert.match(w, /Chưa có tab Tháng 2\/2027/);
  assert.match(w, /THÁNG 1-2027/);
});

