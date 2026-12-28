#!/usr/bin/env node
// =====================================================
// HEALTH — kiểm tra cấu trúc tất cả tab dữ liệu (CHỈ ĐỌC)
//
// Dùng: npm run health
// Kiểm tra: đủ bảng tuần (mỗi tháng 4–5 tuần), cột tiền/ngày, bảng thu nhập.
// KHÔNG ghi gì vào Sheet.
// =====================================================
'use strict';

require('dotenv').config();
const { SPREADSHEET_ID, USERS_SHEET } = require('../src/config');
const { getSheetsClient, getSpreadsheetMeta, readAllValues } = require('../src/sheets-client');
const { findIncompleteUserRows } = require('../src/users');
const { detectTables, normalizeCell } = require('../src/tables');
const { visibleSheets } = require('../src/sheet-meta');
const { isReadOnlySheet, isSystemSheet } = require('../src/sheet-tabs');
const { checkSheetHealth, checkWorkbookMeta } = require('../src/sheet-health');
const { getTodayVN } = require('../src/time');

const LOG_WARN_ROWS = 2000;

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const tabs = visibleSheets(meta)
    .filter(s => !isSystemSheet(s.title) && !isReadOnlySheet(s.title));
  let errors = 0;
  let warnings = 0;

  // Kiểm tra tổng thể từ metadata (tab ẩn, tên tab, thiếu bảng tuần, bảo vệ…)
  const metaRes = checkWorkbookMeta(meta, { todayVN: getTodayVN() });
  if (metaRes.issues.length > 0) {
    console.log('\n📋 Kiểm tra tổng thể workbook:');
    for (const it of metaRes.issues) {
      const mark = it.level === 'error' ? '❌' : '⚠️ ';
      console.log(`   ${mark} ${it.sheet ? it.sheet + ': ' : ''}${it.message}`);
      if (it.level === 'error') errors++; else warnings++;
    }
  }

  // Người Dùng: dòng thiếu Vai trò / Trạng thái (mặc định editor + hoạt động)
  const usersSh = meta.find(m => normalizeCell(m.title) === normalizeCell(USERS_SHEET));
  if (usersSh) {
    try {
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: `'${usersSh.title}'!A2:F`
      });
      const bad = findIncompleteUserRows(res.data.values || []);
      if (bad.length > 0) {
        console.log('\n👥 Người Dùng:');
        for (const b of bad) {
          const miss = [b.missingRole && 'Vai trò', b.missingStatus && 'Trạng thái']
            .filter(Boolean).join(' + ');
          console.log(`   ⚠️  Dòng ${b.row}: thiếu ${miss} — app mặc định coi là ` +
            'editor/hoạt động (xem được tất cả sổ). Điền rõ vào tab Người Dùng.');
          warnings++;
        }
      }
    } catch (e) {
      console.log('   ⚠️  Không đọc được tab Người Dùng:', e.message);
      warnings++;
    }
  }

  // Kích thước NHẬT KÝ (cảnh báo khi quá dài)
  const logSh = meta.find(m => normalizeCell(m.title) === 'nhật ký');
  if (logSh) {
    try {
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: `'${logSh.title}'!A1:K`
      });
      const rows = (res.data.values || []).filter(r =>
        (r || []).some(c => String(c == null ? '' : c).trim() !== ''));
      const dataRows = Math.max(0, rows.length - 1);
      console.log(`\n📝 NHẬT KÝ: ${dataRows} dòng`);
      if (dataRows > LOG_WARN_ROWS) {
        console.log(`   ⚠️  NHẬT KÝ vượt ${LOG_WARN_ROWS} dòng — nên archive bớt để dashboard đọc nhanh.`);
        warnings++;
      }
    } catch (e) {
      console.log('   ⚠️  Không đọc được NHẬT KÝ:', e.message);
      warnings++;
    }
  }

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
