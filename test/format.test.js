// =====================================================
// TEST FORMAT — vùng bảo vệ (protected range) của Sheet
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const {
  isProtectedCell, formatDateColumn, ensureDateTimeColumn, clearPreviousHighlight
} = require('../src/format');
const { HIGHLIGHT_COLOR, NO_FILL_COLOR } = require('../src/config');

const PROTECTIONS = [
  { range: { sheetId: 1, startRowIndex: 2, endRowIndex: 10, startColumnIndex: 0, endColumnIndex: 2 } },
  { range: { sheetId: 2, startRowIndex: 0, endRowIndex: 5, startColumnIndex: 3, endColumnIndex: 4 } }
];

test('isProtectedCell — ô trong dải bị khoá', () => {
  assert.ok(isProtectedCell(PROTECTIONS, 1, 2, 0));   // mép trên
  assert.ok(isProtectedCell(PROTECTIONS, 1, 9, 1));   // mép dưới
  assert.ok(isProtectedCell(PROTECTIONS, 2, 0, 3));
});

test('isProtectedCell — ngoài dải thì không khoá (end là exclusive)', () => {
  assert.ok(!isProtectedCell(PROTECTIONS, 1, 10, 0));  // endRowIndex = 10 → dòng 10 ngoài
  assert.ok(!isProtectedCell(PROTECTIONS, 1, 2, 2));   // endColumnIndex = 2 → cột 2 ngoài
  assert.ok(!isProtectedCell(PROTECTIONS, 1, 1, 0));
  assert.ok(!isProtectedCell(PROTECTIONS, 3, 2, 0));   // khác sheetId
});

test('isProtectedCell — không có bảo vệ thì không khoá', () => {
  assert.ok(!isProtectedCell([], 1, 2, 0));
  assert.ok(!isProtectedCell(undefined, 1, 2, 0));
  assert.ok(!isProtectedCell(null, 1, 2, 0));
});

test('isProtectedCell — range không có start/end = khoá cả sheet', () => {
  const all = [{ range: { sheetId: 1 } }];
  assert.ok(isProtectedCell(all, 1, 0, 0));
  assert.ok(isProtectedCell(all, 1, 999, 25));
  assert.ok(!isProtectedCell(all, 2, 0, 0));
});

// ---------- Định dạng ngày / highlight ----------

function makeTable(over = {}) {
  return Object.assign({
    key: 'TỔNG CHI TUẦN 01',
    tableId: 'tbl-1',
    startCol: 0,
    headerRow: 2,
    lastDataRow: 5,
    dateCol: 0,
    dateColType: 'DATE',
    columnNames: ['NGÀY', 'Anh', 'Em', 'Quỹ', 'Duyệt', 'Nội dung', 'Tiền chi', 'Ai Chi'],
    columnProperties: [
      { columnIndex: 0, columnName: 'NGÀY', columnType: 'DATE' },
      { columnIndex: 1, columnName: 'Anh', columnType: 'DOUBLE' }
    ]
  }, over);
}

test('formatDateColumn — cột TEXT hoặc khoảng rỗng thì bỏ qua', async () => {
  const calls = [];
  const sheets = { spreadsheets: { values: { get: async a => { calls.push(a); return { data: {} }; } } } };
  assert.strictEqual(await formatDateColumn(sheets, 'Tab', 1, makeTable({ dateColType: 'TEXT' }), 6), 0);
  assert.strictEqual(await formatDateColumn(sheets, 'Tab', 1, makeTable(), 3), 0);
  assert.strictEqual(calls.length, 0);
});

test('formatDateColumn — đặt numberFormat theo ngày/giờ và bỏ qua ô bảo vệ', async () => {
  const batch = [];
  const sheets = {
    spreadsheets: {
      values: {
        get: async () => ({ data: { values: [['15/12/2026 10:30'], [''], ['16/12/2026']] } })
      },
      batchUpdate: async args => { batch.push(args); return { data: {} }; }
    }
  };
  const table = makeTable();
  const protections = [{ range: { sheetId: 1, startRowIndex: 4, endRowIndex: 5, startColumnIndex: 0, endColumnIndex: 1 } }];
  const n = await formatDateColumn(sheets, 'Tab', 1, table, 6, protections);
  assert.strictEqual(n, 2);
  assert.strictEqual(batch.length, 1);
  const reqs = batch[0].requestBody.requests;
  assert.strictEqual(reqs.length, 2);
  assert.match(reqs[0].repeatCell.cell.userEnteredFormat.numberFormat.pattern, /hh:mm/);
  assert.strictEqual(reqs[0].repeatCell.range.startRowIndex, 3); // dòng 4
  assert.strictEqual(reqs[1].repeatCell.range.startRowIndex, 5); // dòng 6 (bỏ dòng 5 bị khoá)
});

test('ensureDateTimeColumn — chỉ đổi cột DATE của Table và xoá cache metadata', async () => {
  const batch = [];
  const sheets = { spreadsheets: { batchUpdate: async args => { batch.push(args); return { data: {} }; } } };
  assert.strictEqual(await ensureDateTimeColumn(sheets, 1, makeTable({ tableId: '' })), false);
  assert.strictEqual(await ensureDateTimeColumn(sheets, 1, makeTable({ dateColType: 'TEXT' })), false);
  assert.strictEqual(await ensureDateTimeColumn(sheets, 1, makeTable({ columnProperties: [] })), false);
  assert.strictEqual(batch.length, 0);

  const table = makeTable();
  assert.strictEqual(await ensureDateTimeColumn(sheets, 1, table), true);
  assert.strictEqual(batch.length, 1);
  const req = batch[0].requestBody.requests[0].updateTable;
  assert.strictEqual(req.table.tableId, 'tbl-1');
  assert.strictEqual(req.table.columnProperties[0].columnType, 'DATE_TIME');
  assert.strictEqual(req.fields, 'columnProperties');
});

test('clearPreviousHighlight — bỏ màu dòng cũ, tô vàng dòng mới, gộp extraRequests', async () => {
  const batch = [];
  const sheets = {
    spreadsheets: {
      get: async () => ({
        data: {
          sheets: [{
            data: [{
              rowData: [
                { values: [{ userEnteredFormat: { backgroundColor: HIGHLIGHT_COLOR } }] },
                { values: [{}] }
              ]
            }]
          }]
        }
      }),
      batchUpdate: async args => { batch.push(args); return { data: {} }; }
    }
  };
  const table = makeTable({ key: 'BẢNG MỚI', lastDataRow: 4 });
  const extra = [{ repeatCell: { range: { sheetId: 1 }, fields: 'x' } }];
  const n = await clearPreviousHighlight(sheets, 'Tab', 1, table, 4, 5, extra);
  assert.strictEqual(n, 3);
  const reqs = batch[0].requestBody.requests;
  assert.deepStrictEqual(reqs[0].repeatCell.cell.userEnteredFormat.backgroundColor, NO_FILL_COLOR);
  assert.deepStrictEqual(reqs[1].repeatCell.cell.userEnteredFormat.backgroundColor, HIGHLIGHT_COLOR);
  assert.strictEqual(reqs[1].repeatCell.range.startRowIndex, 5);
  assert.strictEqual(reqs[2], extra[0]);

  // Bảng không có cột → không gọi API
  const empty = await clearPreviousHighlight(sheets, 'Tab', 1, makeTable({ columnNames: [] }), 4, 5);
  assert.strictEqual(empty, 0);
});

test('clearPreviousHighlight — khôi phục màu nền gốc theo cột, không ghi trắng', async () => {
  const batch = [];
  const CUSTOM = { red: 0.9, green: 0.95, blue: 1 };
  const rowData = [
    { values: Array.from({ length: 8 }, () => ({
      userEnteredFormat: { backgroundColor: HIGHLIGHT_COLOR }
    })) },
    { values: [{ userEnteredFormat: { backgroundColor: CUSTOM } }, ...Array.from({ length: 7 }, () => ({}))] }
  ];
  const sheets = {
    spreadsheets: {
      get: async () => ({ data: { sheets: [{ data: [{ rowData }] }] } }),
      batchUpdate: async args => { batch.push(args); return { data: {} }; }
    }
  };
  const table = makeTable({ key: 'BẢNG NỀN MÀU', lastDataRow: 4 });
  const n = await clearPreviousHighlight(sheets, 'Tab', 1, table, 4, null);
  assert.strictEqual(n, 2);
  const reqs = batch[0].requestBody.requests;
  // Cột 0 khôi phục màu xanh nhạt gốc, các cột còn lại về nền trắng
  assert.deepStrictEqual(reqs[0].repeatCell.cell.userEnteredFormat.backgroundColor, CUSTOM);
  assert.strictEqual(reqs[0].repeatCell.range.startColumnIndex, 0);
  assert.strictEqual(reqs[0].repeatCell.range.endColumnIndex, 1);
  assert.deepStrictEqual(reqs[1].repeatCell.cell.userEnteredFormat.backgroundColor, NO_FILL_COLOR);
  assert.strictEqual(reqs[1].repeatCell.range.startColumnIndex, 1);
  assert.strictEqual(reqs[1].repeatCell.range.endColumnIndex, 8);
});

test('clearPreviousHighlight — dòng tô vàng lần trước khôi phục nền mẫu (warm cache)', async () => {
  const batch = [];
  const CUSTOM = { red: 0.85, green: 0.93, blue: 1 };
  const rowData = [
    { values: [{ userEnteredFormat: { backgroundColor: CUSTOM } }, ...Array.from({ length: 7 }, () => ({}))] }
  ];
  const sheets = {
    spreadsheets: {
      get: async () => ({ data: { sheets: [{ data: [{ rowData }] }] } }),
      batchUpdate: async args => { batch.push(args); return { data: {} }; }
    }
  };
  const table = makeTable({ key: 'BẢNG NỀN MÀU 2', lastDataRow: 4 });
  await clearPreviousHighlight(sheets, 'Tab', 1, table, 4, 5);   // cold: đọc mẫu + tô vàng dòng 5
  const n = await clearPreviousHighlight(sheets, 'Tab', 1, table, 5, 6); // warm: khôi phục dòng 5
  assert.strictEqual(n, 3);                                      // 2 khôi phục màu + 1 tô vàng dòng 6
  const reqs = batch[1].requestBody.requests;
  assert.deepStrictEqual(reqs[0].repeatCell.cell.userEnteredFormat.backgroundColor, CUSTOM);
  assert.strictEqual(reqs[0].repeatCell.range.startRowIndex, 5);
  assert.strictEqual(reqs[0].repeatCell.range.startColumnIndex, 0);
  assert.strictEqual(reqs[0].repeatCell.range.endColumnIndex, 1);
  assert.deepStrictEqual(reqs[1].repeatCell.cell.userEnteredFormat.backgroundColor, NO_FILL_COLOR);
  assert.strictEqual(reqs[1].repeatCell.range.startRowIndex, 5);
  assert.deepStrictEqual(reqs[2].repeatCell.cell.userEnteredFormat.backgroundColor, HIGHLIGHT_COLOR);
  assert.strictEqual(reqs[2].repeatCell.range.startRowIndex, 6);
});

test('clearPreviousHighlight — bỏ qua cột bảo vệ khi tô vàng (không gây lỗi protected cell)', async () => {
  const batch = [];
  const sheets = {
    spreadsheets: {
      get: async () => ({ data: { sheets: [{ data: [{ rowData: [] }] }] } }),
      batchUpdate: async args => { batch.push(args); return { data: {} }; }
    }
  };
  const table = makeTable({ key: 'BẢNG KHOÁ CỘT', lastDataRow: 4 });
  const protections = [{
    range: { sheetId: 1, startRowIndex: 2, endRowIndex: 10, startColumnIndex: 5, endColumnIndex: 8 }
  }];
  await clearPreviousHighlight(sheets, 'Tab', 1, table, 4, 5, null, protections);
  const reqs = batch[0].requestBody.requests;
  assert.strictEqual(reqs.length, 1);
  const r = reqs[0].repeatCell.range;
  assert.strictEqual(r.startColumnIndex, 0);
  assert.strictEqual(r.endColumnIndex, 5);   // chỉ tô cột 0..4, không chạm cột khoá 5..7
  assert.strictEqual(r.startRowIndex, 5);
});

test('clearPreviousHighlight — tô liền cột bảo vệ khi service account nằm trong editors', async () => {
  const batch = [];
  const sheets = {
    spreadsheets: {
      get: async () => ({ data: { sheets: [{ data: [{ rowData: [] }] }] } }),
      batchUpdate: async args => { batch.push(args); return { data: {} }; }
    }
  };
  const table = makeTable({ key: 'BẢNG SA LÀ EDITOR', lastDataRow: 4 });
  const protections = [{
    range: { sheetId: 1, startRowIndex: 2, endRowIndex: 10, startColumnIndex: 1, endColumnIndex: 3 },
    editors: { users: ['sa@test.local', 'owner@test.local'] }
  }, {
    range: { sheetId: 1, startRowIndex: 2, endRowIndex: 10, startColumnIndex: 4, endColumnIndex: 5 },
    warningOnly: true
  }];
  await clearPreviousHighlight(sheets, 'Tab', 1, table, 4, 5, null, protections,
    { editorEmail: 'sa@test.local' });
  const reqs = batch[0].requestBody.requests;
  assert.strictEqual(reqs.length, 1);
  const r = reqs[0].repeatCell.range;
  assert.strictEqual(r.startColumnIndex, 0);
  assert.strictEqual(r.endColumnIndex, 8);   // liền A..H, kể cả B,C,E đang bảo vệ
  assert.deepStrictEqual(reqs[0].repeatCell.cell.userEnteredFormat.backgroundColor, HIGHLIGHT_COLOR);
});

test('clearPreviousHighlight — editor không có trong editors thì vẫn bỏ ô bảo vệ', async () => {
  const batch = [];
  const sheets = {
    spreadsheets: {
      get: async () => ({ data: { sheets: [{ data: [{ rowData: [] }] }] } }),
      batchUpdate: async args => { batch.push(args); return { data: {} }; }
    }
  };
  const table = makeTable({ key: 'BẢNG SA KHÔNG QUYỀN', lastDataRow: 4 });
  const protections = [{
    range: { sheetId: 1, startRowIndex: 2, endRowIndex: 10, startColumnIndex: 5, endColumnIndex: 8 },
    editors: { users: ['owner@test.local'] }
  }];
  await clearPreviousHighlight(sheets, 'Tab', 1, table, 4, 5, null, protections,
    { editorEmail: 'sa@test.local' });
  const reqs = batch[0].requestBody.requests;
  assert.strictEqual(reqs.length, 1);
  assert.strictEqual(reqs[0].repeatCell.range.endColumnIndex, 5);
});

test('clearPreviousHighlight — dòng mới bị khoá cả dòng thì không gửi repeatCell', async () => {
  const batch = [];
  const sheets = {
    spreadsheets: {
      get: async () => ({ data: { sheets: [{ data: [{ rowData: [] }] }] } }),
      batchUpdate: async args => { batch.push(args); return { data: {} }; }
    }
  };
  const table = makeTable({ key: 'BẢNG KHOÁ DÒNG', lastDataRow: 4 });
  const protections = [{
    range: { sheetId: 1, startRowIndex: 5, endRowIndex: 6, startColumnIndex: 0, endColumnIndex: 8 }
  }];
  const n = await clearPreviousHighlight(sheets, 'Tab', 1, table, 4, 5, null, protections);
  assert.strictEqual(n, 0);
  assert.strictEqual(batch.length, 0);
});

test('clearPreviousHighlight — khôi phục màu dòng cũ cũng bỏ cột bảo vệ', async () => {
  const batch = [];
  const rowData = [
    { values: Array.from({ length: 8 }, () => ({
      userEnteredFormat: { backgroundColor: HIGHLIGHT_COLOR }
    })) }
  ];
  const sheets = {
    spreadsheets: {
      get: async () => ({ data: { sheets: [{ data: [{ rowData }] }] } }),
      batchUpdate: async args => { batch.push(args); return { data: {} }; }
    }
  };
  const table = makeTable({ key: 'BẢNG KHOÁ KHI KHÔI PHỤC', lastDataRow: 4 });
  const protections = [{
    range: { sheetId: 1, startRowIndex: 3, endRowIndex: 5, startColumnIndex: 6, endColumnIndex: 8 }
  }];
  await clearPreviousHighlight(sheets, 'Tab', 1, table, 4, null, null, protections);
  const reqs = batch[0].requestBody.requests;
  assert.strictEqual(reqs.length, 1);
  assert.strictEqual(reqs[0].repeatCell.range.endColumnIndex, 6);
});
