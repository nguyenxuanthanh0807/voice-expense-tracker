// =====================================================
// TEST ROUTES — ghi khoản chi, thu nhập, chống trùng, retry
// Dùng route-harness (Sheets giả in-memory, không cần credentials).
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, page, rawPost, submit, goal, sessionCookie,
  loadTravelWorkbook, lastLog, rowsWithNote, fake, fixtures, app,
  HIGHLIGHT_COLOR, NO_FILL_COLOR, GOALS_SHEET, currentMonthVN
} = require('../test-support/route-harness');

setupRouteTests();

// ---------- Ghi (fill: dùng dòng trống đã kéo công thức) ----------

test('POST /api/submit-expense — sheetId lạ bị chặn, không ghi nhầm tab', async () => {
  const before = fake.sheet(fixtures.TEST_TITLE).grid.map(r => r.slice());
  const r = await api('POST', '/api/submit-expense', submit({ sheetId: 999999 }));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Không tìm thấy tab/);
  assert.deepStrictEqual(fake.sheet(fixtures.TEST_TITLE).grid, before);
});

test('POST /api/submit-expense — tab TỔNG KẾT bị chặn (chỉ đọc)', async () => {
  fake.load(fixtures.workbook({ withSummarySheet: true }));
  const before = fake.sheet(fixtures.SUMMARY_TITLE).grid.map(r => r.slice());
  const r = await api('POST', '/api/submit-expense', submit({ sheetId: fixtures.SUMMARY_GID }));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /chỉ đọc/);
  assert.deepStrictEqual(fake.sheet(fixtures.SUMMARY_TITLE).grid, before);
});

test('POST /api/submit-expense — điền dòng trống, không đè công thức', async () => {
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.strictEqual(r.json.mode, 'fill');
  assert.strictEqual(r.json.insertedRow, 5);
  assert.deepStrictEqual(r.json.writtenCols, [0, 5, 6]);
  assert.ok(r.json.undoToken);
  assert.strictEqual(r.json.warning, null);

  // Giá trị vào đúng ô (0-based: dòng 5, cột A/F/G)
  assert.match(String(fake.cell(fixtures.TEST_TITLE, 4, 0)), /^\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d{2}/);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 5), 'mì cay');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 6), 50000);

  // Công thức có sẵn của dòng trống không bị ghi đè
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 1), '=IF(H5=TRUE;G5;"0")');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 2), '=IF(H5=FALSE;G5;"0")');

  // Tô vàng dòng vừa ghi
  assert.deepStrictEqual(fake.bgAt(fixtures.TEST_TITLE, 4, 0), HIGHLIGHT_COLOR);

  // Nhật ký ghi đúng người + nội dung + số tiền
  const log = lastLog();
  assert.strictEqual(log[1], fixtures.OWNER);
  assert.strictEqual(log[3], 'ghi');
  assert.strictEqual(log[4], fixtures.TEST_TITLE);
  assert.strictEqual(log[8], 'mì cay');
  assert.strictEqual(log[9], '50000');
  assert.strictEqual(log[10], 'điền dòng trống');
});

test('POST /api/submit-expense — điền dòng trống thiếu công thức thì copy công thức từ dòng trên', async () => {
  const rows = fixtures.defaultRows();
  rows[3] = ['04/12/2026 15:34', '=IF(H4=TRUE;G4;"0")', '=IF(H4=FALSE;G4;"0")', '', 'Em', 'Xăng', 20000, false];
  rows[4] = ['', '', '', '', '', '', '', false];
  fake.load(fixtures.workbook({ rows }));

  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.mode, 'fill');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 1), '=IF(H4=TRUE;G4;"0")');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 2), '=IF(H4=FALSE;G4;"0")');
  assert.ok(fake.getState().batchLog.some(q => q.copyPaste && q.copyPaste.pasteType === 'PASTE_FORMULA'));
});

test('POST /api/submit-expense — ghi "Ai Chi" theo payer=anh', async () => {
  const r = await api('POST', '/api/submit-expense', submit({ payer: 'anh' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.payer, 'anh');
  assert.strictEqual(r.json.mode, 'fill');
  assert.strictEqual(r.json.insertedRow, 5);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 7), true);
  assert.deepStrictEqual(r.json.writtenCols, [0, 5, 6, 7]);
});

test('POST /api/submit-expense — ghi "Ai Chi" theo payer=em', async () => {
  const r = await api('POST', '/api/submit-expense', submit({ payer: 'em' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.payer, 'em');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 7), false);
});

test('NHẬT KÝ — ghi bằng appendCells, không dùng append (tránh lệch cột K–U)', async () => {
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);

  const st = fake.getState();
  assert.strictEqual(st.appends.length, 0, 'không được dùng values.append');
  assert.ok(
    st.batchLog.some(q => q.appendCells),
    'phải ghi nhật ký bằng appendCells'
  );

  const log = lastLog();
  assert.strictEqual(log.length, 11);
  assert.strictEqual(log[3], 'ghi');
  assert.strictEqual(log[9], '50000');
});

test('POST /api/submit-expense — không truyền sheetId thì dùng SHEET_GID', async () => {
  const body = submit();
  delete body.sheetId;
  const r = await api('POST', '/api/submit-expense', body);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.sheetTitle, fixtures.TEST_TITLE);
});

test('POST /api/submit-expense — cảnh báo khi cột tiền là TEXT', async () => {
  fake.load(fixtures.workbook({ amountType: 'TEXT' }));
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);
  assert.match(r.json.warning, /TEXT/);
});

test('POST /api/submit-expense — type=income tự chọn bảng thu nhập', async () => {
  fake.load(fixtures.workbookWithIncome());
  const r = await api('POST', '/api/submit-expense', submit({ type: 'income' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.tableKey, fixtures.INCOME_TABLE_NAME);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 10, 1), 50000);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 10, 6), 'mì cay');
});

test('POST /api/submit-expense — ghi đúng bảng thu nhập đang chọn dù câu không có từ khoá', async () => {
  // Ca thật: "AHA 830k" — parser mặc định expense, nhưng client gửi type theo
  // bảng thu nhập đang chọn → phải ghi vào bảng thu nhập, không đụng Tuần 01.
  fake.load(fixtures.workbookWithIncome());
  const r = await api('POST', '/api/submit-expense', submit({
    type: 'income',
    tableKey: fixtures.INCOME_TABLE_NAME,
    note: 'AHA 830k',
    amount: 830000
  }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.tableKey, fixtures.INCOME_TABLE_NAME);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 10, 1), 830000);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 10, 6), 'AHA 830k');
  // bảng chi phí không bị đụng
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 5), 'Xăng');
});

test('POST /api/submit-expense — chặn ghi nhầm loại bảng', async () => {
  fake.load(fixtures.workbookWithIncome());
  const r = await api('POST', '/api/submit-expense', submit({
    type: 'expense', tableKey: fixtures.INCOME_TABLE_NAME
  }));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /không phải bảng chi phí/);
});

test('POST /api/submit-expense — cột ngày bị khoá thì không gửi định dạng cho ô đó', async () => {
  fake.load(fixtures.workbook({ protectDate: true }));
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);

  const formatReqs = fake.getState().batchLog.filter(q =>
    q.repeatCell && String(q.repeatCell.fields || '').includes('numberFormat'));
  assert.strictEqual(formatReqs.length, 0);
});

test('POST /api/submit-expense — đặt numberFormat ngày cho dòng mới', async () => {
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);

  const formatReqs = fake.getState().batchLog.filter(q =>
    q.repeatCell && String(q.repeatCell.fields || '').includes('numberFormat'));
  assert.ok(formatReqs.length > 0, 'phải đặt định dạng ngày');
});

// ---------- Ghi (insert: không còn dòng trống) ----------

test('POST /api/submit-expense — chèn dòng mới ngay trên dòng tổng', async () => {
  fake.load(fixtures.workbook({ template: false }));

  const r = await api('POST', '/api/submit-expense', submit({ note: 'gửi xe', amount: 5000 }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.mode, 'insert');
  assert.strictEqual(r.json.insertedRow, 5);

  const grid = fake.sheet(fixtures.TEST_TITLE).grid;
  assert.strictEqual(grid.length, 6);
  assert.strictEqual(grid[5][0], 'TỔNG', 'dòng tổng phải bị đẩy xuống dưới dòng mới');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 5), 'gửi xe');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 6), 5000);
  assert.deepStrictEqual(fake.bgAt(fixtures.TEST_TITLE, 4, 0), HIGHLIGHT_COLOR);
  assert.strictEqual(lastLog()[10], 'chèn dòng mới');
});

// ---------- Chống ghi trùng ----------

test('POST /api/submit-expense — cùng nội dung + số tiền trong 2 phút → 409', async () => {
  fake.load(fixtures.workbookWithRecentDuplicate(
    'cà phê', 35000, app.withTime(app.getTodayVN())
  ));

  const r = await api('POST', '/api/submit-expense', submit({ note: 'cà phê', amount: 35000 }));
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.json.duplicate, true);
  assert.strictEqual(r.json.row, 4);
});

test('POST /api/submit-expense — khác số tiền thì vẫn ghi được', async () => {
  fake.load(fixtures.workbookWithRecentDuplicate(
    'cà phê', 35000, app.withTime(app.getTodayVN())
  ));

  const r = await api('POST', '/api/submit-expense', submit({ note: 'cà phê', amount: 40000 }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.mode, 'fill');
});

test('POST /api/submit-expense — force: true cho phép ghi dù trùng 2 phút', async () => {
  fake.load(fixtures.workbookWithRecentDuplicate(
    'cà phê', 35000, app.withTime(app.getTodayVN())
  ));

  const r = await api('POST', '/api/submit-expense',
    submit({ note: 'cà phê', amount: 35000, force: true }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.mode, 'fill');
  assert.match(lastLog()[10], /xác nhận trùng/);
});

// ---------- Chống ghi trùng khi RETRY (idempotency key) ----------

test('POST /api/submit-expense — retry cùng clientRequestId thì KHÔNG ghi thêm dòng', async () => {
  const id = 'req-test-0001';
  const body = submit({ note: 'trà đá', amount: 10000, clientRequestId: id });

  const first = await api('POST', '/api/submit-expense', body);
  assert.strictEqual(first.status, 200);
  assert.ok(!first.json.duplicated);
  assert.match(String(lastLog()[10]), /req:req-test-0001/);
  assert.strictEqual(rowsWithNote('trà đá').length, 1);

  const second = await api('POST', '/api/submit-expense',
    submit({ note: 'trà đá', amount: 10000, clientRequestId: id, isRetry: true }));
  assert.strictEqual(second.status, 200);
  assert.strictEqual(second.json.duplicated, true);
  assert.strictEqual(second.json.insertedRow, first.json.insertedRow);
  assert.strictEqual(rowsWithNote('trà đá').length, 1, 'không được ghi thêm dòng');
});

test('POST /api/submit-expense — cùng id + force: true vẫn ghi thêm (user xác nhận)', async () => {
  const id = 'req-test-0002';
  const body = submit({ note: 'bánh mì', amount: 20000, clientRequestId: id });
  const first = await api('POST', '/api/submit-expense', body);
  assert.strictEqual(first.status, 200);

  const second = await api('POST', '/api/submit-expense',
    submit({ note: 'bánh mì', amount: 20000, clientRequestId: id, isRetry: true, force: true }));
  assert.strictEqual(second.status, 200);
  assert.ok(!second.json.duplicated);
  assert.strictEqual(rowsWithNote('bánh mì').length, 2);
});

test('POST /api/submit-expense — clientRequestId sai định dạng thì bỏ qua, vẫn ghi', async () => {
  const r = await api('POST', '/api/submit-expense',
    submit({ note: 'nước mía', amount: 15000, clientRequestId: 'bad id!', isRetry: true }));
  assert.strictEqual(r.status, 200);
  assert.ok(!r.json.duplicated);
  assert.strictEqual(rowsWithNote('nước mía').length, 1);
});

test('POST /api/submit-expense — dòng đã bị xoá tay thì retry ghi lại (không coi là đã ghi)', async () => {
  const id = 'req-test-0003';
  const first = await api('POST', '/api/submit-expense',
    submit({ note: 'gửi xe 2', amount: 5000, clientRequestId: id }));
  assert.strictEqual(first.status, 200);

  // Giả lập user xoá tay đúng các ô app đã ghi
  for (const c of first.json.writtenCols) {
    fake.setCell(fixtures.TEST_TITLE, first.json.insertedRow - 1, c, '');
  }

  const again = await api('POST', '/api/submit-expense',
    submit({ note: 'gửi xe 2', amount: 5000, clientRequestId: id, isRetry: true }));
  assert.strictEqual(again.status, 200);
  assert.ok(!again.json.duplicated);
  assert.strictEqual(rowsWithNote('gửi xe 2').length, 1);
});

test('POST /api/submit-expense — giới hạn số lần ghi mỗi phút', async () => {
  app.resetSubmitRateLimit();
  const limit = app.SUBMIT_RATE_LIMIT;

  for (let i = 0; i < limit; i++) {
    const r = await api('POST', '/api/submit-expense',
      submit({ note: 'spam ' + i, amount: 1000 + i }));
    assert.strictEqual(r.status, 200, 'lần ' + i + ' phải được phép');
  }

  const blocked = await api('POST', '/api/submit-expense',
    submit({ note: 'spam cuối', amount: 999999 }));
  assert.strictEqual(blocked.status, 429);
  assert.match(blocked.json.error, /quá nhanh/);

  app.resetSubmitRateLimit();
});

test('POST /api/submit-expense — 2 request đồng thời cùng tab: không ghi đè, đủ 2 dòng', async () => {
  app.resetSubmitRateLimit();
  const [a, b] = await Promise.all([
    api('POST', '/api/submit-expense', submit({ note: 'song song A', amount: 11111 })),
    api('POST', '/api/submit-expense', submit({ note: 'song song B', amount: 22222 }))
  ]);
  assert.strictEqual(a.status, 200);
  assert.strictEqual(b.status, 200);
  assert.strictEqual(rowsWithNote('song song A').length, 1);
  assert.strictEqual(rowsWithNote('song song B').length, 1);
  assert.notStrictEqual(a.json.insertedRow, b.json.insertedRow);
});
