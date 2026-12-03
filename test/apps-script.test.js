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

// Bảng mới: NGÀY | em | anh | quỹ | Đã phê duyệt | Tiền chi | Ghi chú
const COL = { date: 1, em: 2, anh: 3, quy: 4, approve: 5, chi: 6, note: 7 };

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
    [HEADER_ROW]: ['', 'NGÀY', 'Chi phí (em trả)', 'Chi phí (anh trả)', 'Tiền ứng (quỹ)', 'Đã phê duyệt', 'Tiền chi', 'Ghi chú'],
    [DATA_ROW]: ['', '03/12/2026', 'xx đ', 'xx đ', 'xx đ', '', 15000, 'Bánh mì']
  };
  return Object.assign(rows, overrides || {});
}

test('Apps Script — chọn Em: lấy tiền từ cột Tiền chi, điền cột em, xoá Tiền chi', () => {
  const rows = baseRows();
  const sheet = makeSheet(rows);
  rows[DATA_ROW][COL.approve] = 'Em';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.em], 15000, 'cột em trả phải được điền');
  assert.strictEqual(rows[DATA_ROW][COL.chi], '', 'cột Tiền chi phải được xoá');
  assert.strictEqual(rows[DATA_ROW][COL.anh], 'xx đ', 'cột anh trả giữ nguyên');
});

test('Apps Script — chọn Anh: điền cột anh', () => {
  const rows = baseRows();
  const sheet = makeSheet(rows);
  rows[DATA_ROW][COL.approve] = 'Anh';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.anh], 15000);
  assert.strictEqual(rows[DATA_ROW][COL.em], 'xx đ');
  assert.strictEqual(rows[DATA_ROW][COL.chi], '');
});

test('Apps Script — dòng cũ (tiền chỉ có trong ghi chú) vẫn xử lý được', () => {
  const rows = baseRows();
  rows[DATA_ROW][COL.chi] = '';            // cột Tiền chi trống
  rows[DATA_ROW][COL.note] = 'Bánh 15.000'; // tiền nằm trong ghi chú
  const sheet = makeSheet(rows);
  rows[DATA_ROW][COL.approve] = 'Em';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.em], 15000);
});

test('Apps Script — đổi Em sang Anh thì chuyển tiền, không nhân đôi', () => {
  const rows = baseRows();
  rows[DATA_ROW][COL.em] = 15000;
  rows[DATA_ROW][COL.chi] = '';
  rows[DATA_ROW][COL.approve] = 'Em';
  const sheet = makeSheet(rows);

  rows[DATA_ROW][COL.approve] = 'Anh';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.anh], 15000);
  assert.strictEqual(rows[DATA_ROW][COL.em], '');
});

test('Apps Script — không ghi đè số tiền nhập tay khác', () => {
  const rows = baseRows();
  rows[DATA_ROW][COL.anh] = 99000;
  const sheet = makeSheet(rows);
  rows[DATA_ROW][COL.approve] = 'Em';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.anh], 99000, 'dữ liệu nhập tay giữ nguyên');
  assert.strictEqual(rows[DATA_ROW][COL.em], 'xx đ', 'không ghi khi cột còn lại có số khác');
});

test('Apps Script — không có số tiền nào thì bỏ qua', () => {
  const rows = baseRows();
  rows[DATA_ROW][COL.chi] = '';
  rows[DATA_ROW][COL.note] = 'mì cay';
  const sheet = makeSheet(rows);
  rows[DATA_ROW][COL.approve] = 'Em';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.em], 'xx đ');
});

test('Apps Script — cột mô tả đặt tên "Nội dung" vẫn nhận', () => {
  const rows = baseRows();
  rows[HEADER_ROW][COL.note] = 'Nội dung';
  rows[DATA_ROW][COL.chi] = '';
  rows[DATA_ROW][COL.note] = 'Bánh 20.000';
  const sheet = makeSheet(rows);
  rows[DATA_ROW][COL.approve] = 'Em';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.em], 20000);
});

test('Apps Script — số âm được điền đúng dấu', () => {
  const rows = baseRows();
  rows[DATA_ROW][COL.chi] = -15000;
  const sheet = makeSheet(rows);
  rows[DATA_ROW][COL.approve] = 'Em';
  sandbox.onEdit(makeEvent(sheet, DATA_ROW, COL.approve));

  assert.strictEqual(rows[DATA_ROW][COL.em], -15000);
});
