const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const {
  isWeeklyTable, weekNumberOf, checkSheetHealth, checkWorkbookHealth,
  weeklyTableCount, checkWorkbookMeta
} = require('../src/sheet-health');

const weekTable = (n, over = {}) => Object.assign({
  kind: 'expense',
  key: `TỔNG CHI TUẦN ${String(n).padStart(2, '0')}`,
  label: `TỔNG CHI TUẦN ${String(n).padStart(2, '0')}`,
  amountCol: 6,
  amountColType: 'CURRENCY',
  dateColType: 'DATE',
  hasAnhCol: true,
  hasEmCol: true
}, over);

const incomeTable = {
  kind: 'income', key: 'TỔNG THU CHẠY SHIP', label: 'TỔNG THU CHẠY SHIP',
  amountCol: 1, amountColType: 'CURRENCY', dateColType: 'TEXT'
};

test('isWeeklyTable / weekNumberOf — nhận diện bảng tuần, bỏ bảng TIỀN CHI CỦA ANH', () => {
  assert.strictEqual(isWeeklyTable(weekTable(3)), true);
  assert.strictEqual(isWeeklyTable(weekTable(3, { label: 'TIỀN CHI CỦA ANH' })), false);
  assert.strictEqual(weekNumberOf(weekTable(6)), 6);
});

test('checkSheetHealth — tháng 5/2027 cần 5 bảng tuần, đủ 5 + thu nhập thì OK', () => {
  const tables = [1, 2, 3, 4, 5].map(n => weekTable(n)).concat([incomeTable]);
  const res = checkSheetHealth({ title: 'THÁNG 5-2027' }, tables);
  assert.strictEqual(res.ok, true);
  assert.deepStrictEqual(res.issues, []);
});

test('checkSheetHealth — thiếu bảng tuần 05 thì báo lỗi', () => {
  const tables = [1, 2, 3, 4].map(n => weekTable(n)).concat([incomeTable]);
  const res = checkSheetHealth({ title: 'THÁNG 5-2027' }, tables);
  assert.strictEqual(res.ok, false);
  assert.ok(res.issues.some(i => i.level === 'error' && /Thiếu bảng tuần 05/.test(i.message)));
});

test('checkSheetHealth — cột tiền TEXT cảnh báo; tab chỉ đọc bỏ qua', () => {
  const tables = [weekTable(1, { amountColType: 'TEXT' })];
  const res = checkSheetHealth({ title: 'DU LỊCH ĐÀ LẠT' }, tables);
  assert.ok(res.issues.some(i => i.level === 'warning' && /TEXT/.test(i.message)));
  const ro = checkSheetHealth({ title: 'TỔNG KẾT ĐÀ LẠT' }, []);
  assert.strictEqual(ro.skipped, true);
  assert.strictEqual(ro.ok, true);
});

test('checkWorkbookHealth — gộp lỗi/cảnh báo nhiều tab', () => {
  const res = checkWorkbookHealth([
    { sheet: { title: 'THÁNG 5-2027' }, tables: [1, 2, 3, 4, 5].map(n => weekTable(n)) },
    { sheet: { title: 'THÁNG 12-2026' }, tables: [weekTable(1, { amountColType: 'TEXT' }), incomeTable] }
  ]);
  assert.strictEqual(res.ok, false);
  assert.ok(res.errors >= 1);
  assert.ok(res.warnings >= 1);
});

const metaTable = n => ({ name: `TỔNG CHI TUẦN ${String(n).padStart(2, '0')}` });
const baseMeta = [
  { title: 'THÁNG 12', sheetId: 1, hidden: false, protectedRanges: [{}],
    tables: [1, 2, 3, 4, 5].map(metaTable) },
  { title: 'THÁNG 1-2027', sheetId: 2, hidden: false, protectedRanges: [{}],
    tables: [1, 2, 3, 4, 5].map(metaTable) },
  { title: 'Người Dùng', sheetId: 3, hidden: true, tables: [] },
  { title: 'NHẬT KÝ', sheetId: 4, hidden: true, tables: [] },
  { title: 'MỤC TIÊU', sheetId: 5, hidden: false, tables: [] }
];

test('weeklyTableCount — đếm bảng TỔNG CHI TUẦN, bỏ TIỀN CHI CỦA ANH', () => {
  assert.strictEqual(weeklyTableCount({
    tables: [metaTable(1), { name: 'TIỀN CHI CỦA ANH' }, { name: 'TỔNG THU CHẠY SHIP' }]
  }), 1);
});

test('checkWorkbookMeta — workbook chuẩn thì sạch', () => {
  const res = checkWorkbookMeta(baseMeta, { todayVN: '17/12/2026' });
  assert.strictEqual(res.ok, true);
  assert.deepStrictEqual(res.issues, []);
});

test('checkWorkbookMeta — tab tháng tương lai tạo sẵn đang ẩn thì KHÔNG cảnh báo', () => {
  const meta = baseMeta.map(m => m.title === 'THÁNG 1-2027' ? { ...m, hidden: true } : m);
  const res = checkWorkbookMeta(meta, { todayVN: '17/12/2026' });
  assert.ok(!res.issues.some(i => /đang ẩn/.test(i.message)));
});

test('checkWorkbookMeta — tab tháng hiện tại đang ẩn, không có tab mới hơn → cảnh báo + gợi ý unhide', () => {
  const meta = [
    { ...baseMeta[0], hidden: true },
    { ...baseMeta[1], hidden: true },
    ...baseMeta.slice(2)
  ];
  const res = checkWorkbookMeta(meta, { todayVN: '17/12/2026' });
  const w = res.issues.find(i => /đang ẩn/.test(i.message));
  assert.ok(w);
  assert.match(w.message, /month:unhide/);
});

test('checkWorkbookMeta — ẩn tháng hiện tại nhưng có tab tháng mới hơn đang hiện (chốt sổ) → không cảnh báo', () => {
  const meta = baseMeta.map(m => m.title === 'THÁNG 12' ? { ...m, hidden: true } : m);
  const res = checkWorkbookMeta(meta, { todayVN: '17/12/2026' });
  assert.ok(!res.issues.some(i => /đang ẩn/.test(i.message)));
});

test('checkWorkbookMeta — cảnh báo sổ du lịch / TỔNG KẾT chưa có vùng bảo vệ', () => {
  const meta = baseMeta.concat([
    { title: 'DU LỊCH PHƯỚC HẢI', hidden: false, protectedRanges: [], tables: [] },
    { title: 'TỔNG KẾT PHƯỚC HẢI', hidden: false, protectedRanges: [], tables: [] },
    { title: 'TỔNG KẾT BACKUP DU LỊCH PHƯỚC HẢI', hidden: false, protectedRanges: [], tables: [] }
  ]);
  const res = checkWorkbookMeta(meta, { todayVN: '17/12/2026' });
  assert.ok(res.issues.some(i => i.sheet === 'DU LỊCH PHƯỚC HẢI' && /bảo vệ/.test(i.message)));
  assert.ok(res.issues.some(i => i.sheet === 'TỔNG KẾT PHƯỚC HẢI' && /bảo vệ/.test(i.message)));
  assert.ok(!res.issues.some(i => /BACKUP/.test(i.sheet || '')));
});

test('checkWorkbookMeta — cảnh báo tên tab gần đúng và thiếu bảng tuần', () => {
  const meta = baseMeta.concat([
    { title: 'THÁNG 1-2027-bản gốc', hidden: true, tables: [] },
    { title: 'THÁNG 5-2027', hidden: true, protectedRanges: [{}],
      tables: [1, 2, 3, 4].map(metaTable) }
  ]);
  const res = checkWorkbookMeta(meta, { todayVN: '17/12/2026' });
  assert.ok(res.issues.some(i => /không đúng quy ước/.test(i.message)));
  assert.ok(res.issues.some(i => /Chỉ có 4\/5 bảng tuần/.test(i.message)));
});

test('checkWorkbookMeta — cảnh báo chưa có Protect ranges và thiếu tab hệ thống', () => {
  const meta = baseMeta
    .map(m => m.title === 'THÁNG 1-2027' ? { ...m, protectedRanges: [] } : m)
    .filter(m => m.title !== 'MỤC TIÊU');
  const res = checkWorkbookMeta(meta, { todayVN: '17/12/2026' });
  assert.ok(res.issues.some(i => /Chưa có vùng bảo vệ/.test(i.message)));
  assert.ok(res.issues.some(i => /Thiếu tab hệ thống "MỤC TIÊU"/.test(i.message)));
});
