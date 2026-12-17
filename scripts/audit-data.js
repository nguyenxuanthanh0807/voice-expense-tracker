#!/usr/bin/env node
// =====================================================
// AUDIT DATA — rà dòng dữ liệu bất thường (CHỈ ĐỌC, không ghi Sheet)
//
// Dùng: npm run audit:data
// Kiểm tra: dòng có "Tiền ứng (quỹ)" > 0 nhưng "Tiền chi" = 0/trống
// (khoản chi không được cộng vào tổng tuần).
// Thêm --strict để trả mã lỗi 1 khi có cảnh báo.
// =====================================================
'use strict';

require('dotenv').config();
const { getSheetsClient, getSpreadsheetMeta, readAllValues } = require('../src/sheets-client');
const { detectTables } = require('../src/tables');
const { visibleSheets } = require('../src/sheet-meta');
const { isReadOnlySheet, isSystemSheet } = require('../src/sheet-tabs');
const { auditSheetData } = require('../src/data-audit');

const STRICT = process.argv.includes('--strict');

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const tabs = visibleSheets(meta)
    .filter(s => !isSystemSheet(s.title) && !isReadOnlySheet(s.title));

  const issues = [];
  for (const sh of tabs) {
    const rows = await readAllValues(sheets, sh.title, { fresh: true });
    const tables = detectTables(rows, sh.tables || []);
    issues.push(...auditSheetData(sh.title, tables, rows));
  }

  if (issues.length === 0) {
    console.log('\n✅ Không thấy dòng nào có "Tiền ứng" > 0 mà "Tiền chi" = 0.\n');
    return;
  }
  console.log(`\n⚠️  ${issues.length} dòng cần kiểm tra (có "Tiền ứng" > 0 nhưng "Tiền chi" = 0):`);
  for (const it of issues) {
    console.log(`   - ${it.sheet} · ${it.table} · dòng ${it.row}: "${it.note}" ` +
      `(tiền ứng ${it.fund}, tiền chi ${it.amount})`);
  }
  console.log('\n👉 Xác nhận với khách đây có phải khoản chi thật không rồi mới sửa cột "Tiền chi".');
  console.log('KHÔNG có dữ liệu nào bị ghi vào Sheet.\n');
  if (STRICT) process.exitCode = 1;
})().catch(e => {
  console.error('❌ Lỗi audit dữ liệu:', e.message);
  process.exit(1);
});
