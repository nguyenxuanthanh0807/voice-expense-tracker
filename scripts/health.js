#!/usr/bin/env node
// =====================================================
// HEALTH — kiểm tra cấu trúc tất cả tab dữ liệu (CHỈ ĐỌC)
//
// Dùng: npm run health
// Kiểm tra: đủ bảng tuần (kể cả tháng 6 tuần), cột tiền/ngày, bảng thu nhập.
// KHÔNG ghi gì vào Sheet.
// =====================================================
'use strict';

require('dotenv').config();
const { getSheetsClient, getSpreadsheetMeta, readAllValues } = require('../src/sheets-client');
const { detectTables } = require('../src/tables');
const { visibleSheets } = require('../src/sheet-meta');
const { isReadOnlySheet, isSystemSheet } = require('../src/sheet-tabs');
const { checkSheetHealth } = require('../src/sheet-health');

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const tabs = visibleSheets(meta)
    .filter(s => !isSystemSheet(s.title) && !isReadOnlySheet(s.title));
  let errors = 0;
  let warnings = 0;

  for (const sh of tabs) {
    const rows = await readAllValues(sheets, sh.title);
    const tables = detectTables(rows, sh.tables || []);
    const res = checkSheetHealth(sh, tables);
    if (res.skipped) continue;
    console.log(`\n${res.ok ? '✅' : '❌'} ${sh.title}: ${tables.length} bảng`);
    for (const it of res.issues) {
      const mark = it.level === 'error' ? '❌' : '⚠️ ';
      console.log(`   ${mark} ${it.message}`);
      if (it.level === 'error') errors++; else warnings++;
    }
  }

  console.log(`\nTổng: ${errors} lỗi, ${warnings} cảnh báo (chỉ đọc, không ghi Sheet).`);
  process.exit(errors ? 1 : 0);
})().catch(e => {
  console.error('❌ Lỗi kiểm tra sức khoẻ Sheet:', e.message);
  process.exit(1);
});
