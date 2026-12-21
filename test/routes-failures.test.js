// =====================================================
// TEST ROUTES — lỗi sau khi ghi (công thức, tô màu, nhật ký, đọc lại)
// Dòng đã vào Sheet thì KHÔNG được trả 500; phải trả success + warnings.
// =====================================================
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, submit, fake, fixtures
} = require('../test-support/route-harness');
const faults = require('../test-support/fake-faults');

setupRouteTests();
afterEach(() => faults.reset());

const isCopyPaste = a => ((a.requestBody || {}).requests || []).some(q => q.copyPaste);
const isRepeatCell = a => ((a.requestBody || {}).requests || []).some(q => q.repeatCell);
const isAppendCells = a => ((a.requestBody || {}).requests || []).some(q => q.appendCells);
const isUpdateTable = a => ((a.requestBody || {}).requests || []).some(q => q.updateTable);
const isReadBackRow5 = a => /'Bản sao của THÁNG 12'!A5:H5/.test(String(a.range || ''));

test('POST /api/submit-expense — ghi bình thường: warnings rỗng, có undoToken', async () => {
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.json.warnings, []);
  assert.ok(r.json.undoToken);
});

test('POST /api/submit-expense — ghi NHẬT KÝ lỗi vẫn 200 + cảnh báo', async () => {
  faults.failNext('batchUpdate', new Error('log down'), { match: isAppendCells });
  const r = await api('POST', '/api/submit-expense', submit({ note: 'trà sữa', amount: 30000 }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.ok(r.json.warnings.some(w => /Không ghi được NHẬT KÝ/.test(w)));
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 5), 'trà sữa');
});

test('POST /api/submit-expense — log lỗi rồi retry cùng clientRequestId: không ghi trùng', async () => {
  const id = 'req-log-fail-01';
  faults.failNext('batchUpdate', new Error('log down'), { match: isAppendCells });
  const first = await api('POST', '/api/submit-expense',
    submit({ note: 'cà phê sữa', amount: 25000, clientRequestId: id }));
  assert.strictEqual(first.status, 200);
  assert.ok(first.json.warnings.some(w => /Không ghi được NHẬT KÝ/.test(w)));
  assert.strictEqual(fake.sheet(fixtures.TEST_TITLE).grid
    .filter(r => String((r || [])[5] || '').trim() === 'cà phê sữa').length, 1);

  // Retry: NHẬT KÝ vẫn không có req id → phải tìm thấy dòng đã ghi trong bảng
  const again = await api('POST', '/api/submit-expense',
    submit({ note: 'cà phê sữa', amount: 25000, clientRequestId: id, isRetry: true }));
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.json.duplicated, true);
  assert.strictEqual(again.json.insertedRow, first.json.insertedRow);
  assert.strictEqual(fake.sheet(fixtures.TEST_TITLE).grid
    .filter(r => String((r || [])[5] || '').trim() === 'cà phê sữa').length, 1);
});

test('POST /api/submit-expense — copy dòng phía trên lỗi (chèn dòng) vẫn 200 + cảnh báo', async () => {
  fake.load(fixtures.workbook({ template: false }));
  faults.failNext('batchUpdate', new Error('copy lỗi'), { match: isCopyPaste });
  const r = await api('POST', '/api/submit-expense', submit({ note: 'gửi xe', amount: 5000 }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.mode, 'insert');
  assert.ok(r.json.warnings.some(w => /Không copy được dòng phía trên/.test(w)));
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 5), 'gửi xe');
});

test('POST /api/submit-expense — tô màu lỗi vẫn 200, dòng đã ghi, KHÔNG hiện cảnh báo cho khách', async () => {
  faults.failNext('batchUpdate', new Error('tô lỗi'), { match: isRepeatCell });
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);
  assert.ok(!r.json.warnings.some(w => /Không tô được dòng mới/.test(w)));
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 6), 50000);
});

test('POST /api/submit-expense — bảng có cột công thức bị khoá: không tô vào ô bảo vệ', async () => {
  const wb = fixtures.workbookWithIncome();
  wb[0].protectedRanges = [{
    range: {
      sheetId: fixtures.TEST_GID,
      startRowIndex: 7, endRowIndex: 50,
      startColumnIndex: 3, endColumnIndex: 6
    }
  }];
  fake.load(wb);
  const r = await api('POST', '/api/submit-expense', submit({ type: 'income', note: 'ship 1 tuần', amount: 830000 }));
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.json.warnings, []);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 10, 1), 830000);
  const fills = fake.getState().batchLog
    .filter(q => q.repeatCell && q.repeatCell.fields === 'userEnteredFormat.backgroundColor');
  assert.ok(fills.length > 0);
  for (const f of fills) {
    const rg = f.repeatCell.range;
    assert.ok(rg.endColumnIndex <= 3 || rg.startColumnIndex >= 6,
      `repeatCell chạm cột bảo vệ: ${rg.startColumnIndex}-${rg.endColumnIndex}`);
  }
});

test('POST /api/submit-expense — không đọc lại được dòng: vẫn 200, không ký undo', async () => {
  faults.failNext('values.get', new Error('readback lỗi'),
    { match: isReadBackRow5, skip: 1 });
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);
  assert.ok(r.json.warnings.some(w => /Không đọc lại được dòng vừa ghi/.test(w)));
  assert.strictEqual(r.json.undoToken, null);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 6), 50000);
});

test('POST /api/submit-expense — đổi cột ngày DATE→DATE_TIME lỗi vẫn 200 + cảnh báo', async () => {
  faults.failNext('batchUpdate', new Error('đổi kiểu cột lỗi'), { match: isUpdateTable });
  const r = await api('POST', '/api/submit-expense', submit({ note: 'bún bò', amount: 45000 }));
  assert.strictEqual(r.status, 200);
  assert.ok(r.json.warnings.some(w => /Không đổi được cột ngày sang ngày\+giờ/.test(w)));
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 5), 'bún bò');
});

test('POST /api/submit-expense — đọc lại lệch tạm thời nhưng dữ liệu vẫn đúng: tự đối chiếu, có undoToken', async () => {
  faults.onNext('values.get', async (args, orig) => {
    const res = await orig(args);
    if (isReadBackRow5(args)) {
      const out = JSON.parse(JSON.stringify(res));
      if (out.data && out.data.values && out.data.values[0]) {
        out.data.values[0][6] = 12345; // giả lập lần đọc đầu trả số tiền lệch
      }
      return out;
    }
    return res;
  }, { match: isReadBackRow5, skip: 1 });
  const r = await api('POST', '/api/submit-expense', submit({ note: 'bún bò', amount: 45000 }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.verified, true);
  assert.ok(r.json.undoToken);
  assert.ok(!r.json.warnings.some(w => /không khớp/.test(w)));
});

test('POST /api/submit-expense — dòng bị ghi đè sau khi ghi: 200 + cảnh báo lệch, không ký undo', async () => {
  faults.onNext('values.get', async (args, orig) => {
    // Giả lập instance khác ghi đè ô tiền ngay trước bước đọc lại
    fake.setCell(fixtures.TEST_TITLE, 4, 6, 99999);
    return orig(args);
  }, { match: isReadBackRow5, skip: 1 });
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);
  assert.ok(r.json.warnings.some(w => /Dữ liệu đọc lại không khớp cột 7/.test(w)));
  assert.strictEqual(r.json.undoToken, null);
});
