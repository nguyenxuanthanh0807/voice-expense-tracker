// =====================================================
// TEST TABLE-OPTIONS — nhãn "Tuần 01" cho select chọn bảng
// Hàm thuần: không cần credentials, không gọi mạng.
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const {
  weekOf, rawName, optionLabel, weekRangeOf, buildTableOptions, pickWeekTable
} = require('../src/table-options');

/** Bảng giả giống kết quả detectTables() */
function tbl(key, rows, columnNames) {
  return { key, label: `${key} (${rows} dòng)`, rows, columnNames: columnNames || [] };
}

test('pickWeekTable — đang ở bảng tuần thì chuyển theo ngày', () => {
  const list = [1, 2, 3, 4, 5].map(n => ({
    ...tbl(`TỔNG CHI TUẦN 0${n}`, 0), kind: 'expense'
  }));
  const out = pickWeekTable(list, list[0], { d: 9, m: 1, y: 2027 }, { month: 1, year: 2027 });
  assert.strictEqual(out.table.key, 'TỔNG CHI TUẦN 02');
  assert.deepStrictEqual(out.adjusted, { from: 1, to: 2 });

  // Đã đúng tuần → không đổi
  const same = pickWeekTable(list, list[1], { d: 9, m: 1, y: 2027 }, { month: 1, year: 2027 });
  assert.strictEqual(same.adjusted, null);

  // Ngày khác tháng với tab → giữ nguyên
  const otherMonth = pickWeekTable(list, list[0], { d: 9, m: 12, y: 2026 }, { month: 1, year: 2027 });
  assert.strictEqual(otherMonth.table.key, 'TỔNG CHI TUẦN 01');

  // 28/12/2026 thuộc tháng 1/2027 tuần 1 (dù ngày là tháng 12)
  const dec28 = pickWeekTable(list, list[2], { d: 28, m: 12, y: 2026 }, { month: 1, year: 2027 });
  assert.strictEqual(dec28.table.key, 'TỔNG CHI TUẦN 01');
  assert.deepStrictEqual(dec28.adjusted, { from: 3, to: 1 });
  // 27/12/2026 vẫn thuộc tháng 12 → tab tháng 1 giữ nguyên
  const dec27 = pickWeekTable(list, list[0], { d: 27, m: 12, y: 2026 }, { month: 1, year: 2027 });
  assert.strictEqual(dec27.table.key, 'TỔNG CHI TUẦN 01');
  assert.strictEqual(dec27.adjusted, null);

  // Không phải bảng tuần → giữ nguyên
  const ledger = { key: 'TIỀN CHI CỦA ANH', label: 'TIỀN CHI CỦA ANH', kind: 'expense' };
  assert.strictEqual(
    pickWeekTable(list, ledger, { d: 9, m: 1, y: 2027 }, { month: 1, year: 2027 }).table,
    ledger
  );
});

test('weekOf — nhận số tuần từ tên bảng', () => {
  assert.strictEqual(weekOf(tbl('TỔNG CHI TUẦN 01', 12)), 1);
  assert.strictEqual(weekOf(tbl('TUẦN 4', 3)), 4);
  assert.strictEqual(weekOf(tbl('TỔNG CHI TUẦN 04_2', 5)), 4);
  assert.strictEqual(weekOf({ key: 'x', label: 'chi phí tuần 12' }), 12);
});

test('weekOf — bảng không phải tuần / dữ liệu lạ', () => {
  assert.strictEqual(weekOf(tbl('TIỀN CHI CỦA ANH', 9)), 0);
  assert.strictEqual(weekOf({ key: '3' }), 0);
  assert.strictEqual(weekOf(null), 0);
  assert.strictEqual(weekOf(tbl('TUẦN 99', 1)), 0);   // ngoài khoảng 1..53
});

test('rawName — bỏ đuôi số dòng do detectTables thêm', () => {
  assert.strictEqual(
    rawName({ key: 'TUẦN 04_2', label: 'TUẦN 04_2 (5 dòng)' }),
    'TUẦN 04_2'
  );
});

test('optionLabel — "Tuần 01 · 12 dòng", bảng khác giữ tên', () => {
  assert.strictEqual(optionLabel(tbl('TỔNG CHI TUẦN 01', 12)), 'Tuần 01 · 12 dòng');
  assert.strictEqual(optionLabel(tbl('TIỀN CHI CỦA ANH', 9)), 'TIỀN CHI CỦA ANH (9 dòng)');
});

test('optionLabel — bỏ hậu tố _N do nhân bản Table để lại', () => {
  assert.strictEqual(optionLabel(tbl('TỔNG THU CHẠY SHIP_6', 0)), 'TỔNG THU CHẠY SHIP (0 dòng)');
  assert.strictEqual(optionLabel(tbl('TIỀN CHI CỦA ANH_6', 9)), 'TIỀN CHI CỦA ANH (9 dòng)');
  assert.strictEqual(optionLabel({ key: 'X_2', label: 'X_2' }), 'X');
});

test('buildTableOptions — tuần tăng dần, bảng khác xuống cuối, đúng selected', () => {
  const opts = buildTableOptions([
    tbl('TIỀN CHI CỦA ANH', 9),
    tbl('TỔNG CHI TUẦN 03', 7),
    tbl('TỔNG CHI TUẦN 01', 12),
    tbl('TỔNG CHI TUẦN 02', 10)
  ], 'TỔNG CHI TUẦN 03');

  assert.deepStrictEqual(opts.map(o => o.week), [1, 2, 3, 0]);
  assert.deepStrictEqual(opts.map(o => o.label), [
    'Tuần 01 · 12 dòng',
    'Tuần 02 · 10 dòng',
    'Tuần 03 · 7 dòng',
    'TIỀN CHI CỦA ANH (9 dòng)'
  ]);
  assert.strictEqual(opts.filter(o => o.selected).length, 1);
  assert.strictEqual(opts.find(o => o.selected).key, 'TỔNG CHI TUẦN 03');
});

test('buildTableOptions — 2 bảng cùng tuần thì thêm tên gốc để phân biệt', () => {
  const opts = buildTableOptions([
    tbl('TỔNG CHI TUẦN 04', 6),
    tbl('TỔNG CHI TUẦN 04_2', 8)
  ], 'TỔNG CHI TUẦN 04_2');

  assert.strictEqual(opts[0].label, 'Tuần 04 · 6 dòng · TỔNG CHI TUẦN 04');
  assert.strictEqual(opts[1].label, 'Tuần 04 · 8 dòng · TỔNG CHI TUẦN 04_2');
  assert.strictEqual(opts[1].selected, true);
});

test('buildTableOptions — hasPayer theo cột "Ai Chi"', () => {
  const withPayer = tbl('TỔNG CHI TUẦN 01', 2, ['NGÀY', 'Ai Chi', 'Tiền chi']);
  const without = tbl('TỔNG THU', 2, ['NGÀY', 'Thu nhập']);
  const opts = buildTableOptions([withPayer, without], 'TỔNG THU');

  assert.strictEqual(opts[0].hasPayer, true);
  assert.strictEqual(opts[1].hasPayer, false);
});

test('buildTableOptions — giữ kind để client tự chọn bảng thu/chi', () => {
  const opts = buildTableOptions([
    { ...tbl('TỔNG CHI TUẦN 01', 2), kind: 'expense' },
    { ...tbl('TỔNG THU CHẠY SHIP', 2), kind: 'income' }
  ], 'TỔNG THU CHẠY SHIP');

  assert.strictEqual(opts.find(o => o.key === 'TỔNG THU CHẠY SHIP').kind, 'income');
  assert.strictEqual(opts.find(o => o.key === 'TỔNG CHI TUẦN 01').kind, 'expense');
});

test('optionLabel — ưu tiên dataRows (bỏ dòng trắng) nếu có', () => {
  assert.strictEqual(
    optionLabel({ key: 'TỔNG CHI TUẦN 04', rows: 2, dataRows: 0 }),
    'Tuần 04 · 0 dòng'
  );
});

test('weekRangeOf — tính khoảng ngày từ số tuần + tháng của tab', () => {
  assert.strictEqual(weekRangeOf(3, { month: 12, year: 2026 }), '14/12-20/12');
  assert.strictEqual(weekRangeOf(4, { month: 12, year: 2026 }), '21/12-27/12');
  assert.strictEqual(weekRangeOf(1, { month: 2, year: 2027 }), '01/02-07/02');
  // Thiếu năm / số tuần sai → rỗng (để dùng khoảng ghi trong ô tiêu đề)
  assert.strictEqual(weekRangeOf(3, { month: 12, year: null }), '');
  assert.strictEqual(weekRangeOf(0, { month: 12, year: 2026 }), '');
  assert.strictEqual(weekRangeOf(3, null), '');
});

test('optionLabel — khoảng ngày đúng tháng kể cả khi ô tiêu đề Sheet bị cũ', () => {
  // THÁNG 12/2026: tuần 3 = 14/12-20/12, nhưng ô A trong Sheet còn "TUẦN 12-13/12"
  const stale = tbl('TỔNG CHI TUẦN 03', 15, ['TUẦN 12-13/12', 'Chi phí (Anh trả)']);
  assert.strictEqual(
    optionLabel(stale, { month: 12, year: 2026 }),
    'Tuần 03 · 14/12-20/12 · 15 dòng'
  );
  // Không truyền tháng → ô tiêu đề kiểu cũ "12-13/12" không phải khoảng tuần → bỏ
  assert.strictEqual(optionLabel(stale), 'Tuần 03 · 15 dòng');
  // Ô tiêu đề đúng dạng "14/12-20/12" (các tab 2027) → dùng được khi thiếu tháng
  const proper = tbl('TỔNG CHI TUẦN 01', 5, ['01/02-07/02', 'Chi phí (Anh trả)']);
  assert.strictEqual(optionLabel(proper), 'Tuần 01 · 01/02-07/02 · 5 dòng');
});

test('buildTableOptions — mỗi tuần kèm khoảng ngày để khách khỏi nhầm', () => {
  const opts = buildTableOptions([
    tbl('TỔNG CHI TUẦN 03', 15, ['TUẦN 12-13/12']),
    tbl('TỔNG CHI TUẦN 04', 0, ['TUẦN 19-20/12'])
  ], 'TỔNG CHI TUẦN 03', { month: 12, year: 2026 });

  assert.deepStrictEqual(opts.map(o => o.label), [
    'Tuần 03 · 14/12-20/12 · 15 dòng',
    'Tuần 04 · 21/12-27/12 · 0 dòng'
  ]);
});

test('buildTableOptions — rỗng / null an toàn', () => {
  assert.deepStrictEqual(buildTableOptions(null, 'x'), []);
  assert.deepStrictEqual(buildTableOptions([], null), []);
});
