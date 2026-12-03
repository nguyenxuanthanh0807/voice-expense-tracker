const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Nạp file Apps Script (docs/apps-script/approve.gs) vào sandbox để test logic
const gsPath = path.join(__dirname, '..', 'docs', 'apps-script', 'approve.gs');
const code = fs.readFileSync(gsPath, 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(code, sandbox);

const { parseAmountFromText, isEmptyValue } = sandbox;

test('Apps Script — tách số tiền từ ghi chú', () => {
  const cases = [
    ['mì cay', 0],
    ['xăng', 0],
    ['Alo 1234 50k', 50000],
    ['Ngày 03 tháng 12 50.000', 50000],
    ['Bánh 10.000', 10000],
    ['cơm 15k — 15.000 đ', 15000],
    ['Mì cay — 50.000 đ', 50000],
    ['trà sữa 30k', 30000],
    ['1.500.000 đ', 1500000],
    ['2tr5', 2500000],
    ['mua áo 491.000 đ', 491000],
    ['15.000', 15000],
    ['Bánh -15.000', -15000],
    ['-50k', -50000],
    ['âm 25k', -25000],
    ['trừ 15.000', -15000]
  ];
  for (const [input, expected] of cases) {
    assert.strictEqual(parseAmountFromText(input), expected, `input: ${input}`);
  }
});

test('Apps Script — nhận diện ô trống (kể cả placeholder "xx đ")', () => {
  assert.ok(isEmptyValue(''));
  assert.ok(isEmptyValue(null));
  assert.ok(isEmptyValue(undefined));
  assert.ok(isEmptyValue('xx đ'));
  assert.ok(isEmptyValue('XX'));
  assert.ok(!isEmptyValue(0));
  assert.ok(!isEmptyValue(50000));
  assert.ok(!isEmptyValue('50.000 đ'));
});

// ---------- Mô phỏng Sheet (1-based) để test onEdit ----------
const HEADER_ROW = 21;
const DATA_ROW = 34;
const COL = { date: 1, em: 2, anh: 3, quy: 4, approve: 5, note: 6 };

function makeSheet(rows) {
  return {
    getRange(r, c) {
      return {
        getValue: () => (rows[r] && rows[r][c] !== undefined ? rows[r][c] : ''),
        setValue: (v) => { rows[r] = rows[r] || []; rows[r][c] = v; },
        clearContent: () => { if (rows[r]) rows[r][c] = ''; }
      };
    }
  };
}

function makeEvent(sheet, row, col) {
  return {
    range: {
      getSheet: () => sheet,
      getRow: () => row,
      getNumRows: () => 1,
      getColumn: () => col
    }
  };
}

function baseRows(overrides) {
  const rows = {
    [HEADER_ROW]: ['', 'NGÀY', 'Chi phí (em trả)', 'Chi phí (anh trả)', 'Tiền ứng (quỹ)', 'Đã phê duyệt', 'Ghi chú'],
    [DATA_ROW]: ['', '03/12/2026', 'xx đ', 'xx đ', 'xx đ', '', 'Bánh 15.000']
  };
  return Object.assign(rows, overrides || {});
}

test('Apps Script — chọn Em thì điền số tiền vào cột em trả', () => {
  const rows = baseRows();
  const sheet = makeSheet(rows);
  rows[DATA_ROW][COL.approve] = 'Em';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.em], 15000, 'cột em trả phải được điền 15000');
  assert.strictEqual(rows[DATA_ROW][COL.anh], 'xx đ', 'cột anh trả giữ nguyên');
});

test('Apps Script — chọn Anh thì điền vào cột anh trả', () => {
  const rows = baseRows();
  const sheet = makeSheet(rows);
  rows[DATA_ROW][COL.approve] = 'Anh';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.anh], 15000);
  assert.strictEqual(rows[DATA_ROW][COL.em], 'xx đ');
});

test('Apps Script — đổi Em sang Anh thì chuyển số tiền, không nhân đôi', () => {
  const rows = baseRows();
  rows[DATA_ROW][COL.em] = 15000;
  rows[DATA_ROW][COL.approve] = 'Em';
  const sheet = makeSheet(rows);

  rows[DATA_ROW][COL.approve] = 'Anh';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.anh], 15000, 'cột anh trả phải có 15000');
  assert.strictEqual(rows[DATA_ROW][COL.em], '', 'cột em trả phải được xoá');
});

test('Apps Script — không ghi đè số tiền người dùng đã nhập tay', () => {
  const rows = baseRows();
  rows[DATA_ROW][COL.anh] = 99000; // nhập tay
  rows[DATA_ROW][COL.approve] = 'Em';
  const sheet = makeSheet(rows);

  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.anh], 99000, 'dữ liệu nhập tay phải giữ nguyên');
  assert.strictEqual(rows[DATA_ROW][COL.em], 'xx đ', 'không ghi khi cột còn lại đã có số khác');
});

test('Apps Script — ghi chú không có số tiền thì bỏ qua', () => {
  const rows = baseRows();
  rows[DATA_ROW][COL.note] = 'mì cay';
  rows[DATA_ROW][COL.approve] = 'Em';
  const sheet = makeSheet(rows);

  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.em], 'xx đ', 'không điền khi không tìm thấy số tiền');
});

test('Apps Script — số âm được điền đúng dấu', () => {
  const rows = baseRows();
  rows[DATA_ROW][COL.note] = 'Bánh -15.000';
  rows[DATA_ROW][COL.approve] = 'Em';
  const sheet = makeSheet(rows);

  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.em], -15000, 'phải điền -15000, không phải 15000');
});
