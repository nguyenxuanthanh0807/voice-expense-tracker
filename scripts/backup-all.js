#!/usr/bin/env node
// =====================================================
// BACKUP-ALL — dump values + formulas của tất cả tab dữ liệu ra backups/ (CHỈ ĐỌC Sheet)
//
// Dùng: npm run backup:all
// Không tạo/xoá/sửa gì trên Google Sheet; chỉ ghi file JSON trong backups/ (đã gitignore).
// =====================================================
'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { SPREADSHEET_ID } = require('../src/config');
const { getSheetsClient, getSpreadsheetMeta } = require('../src/sheets-client');
const { visibleSheets } = require('../src/sheet-meta');
const { isReadOnlySheet, isSystemSheet } = require('../src/sheet-tabs');
const { getTimestampVN, getTodayVN, getTimeWithSecondsVN } = require('../src/time');

function stamp() {
  const [d, m, y] = getTodayVN().split('/');
  const t = getTimeWithSecondsVN().slice(0, 5).replace(':', '');
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}-${t}`;
}

const quoteTitle = title => `'${String(title).replace(/'/g, "''")}'`;

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const tabs = visibleSheets(meta)
    .filter(s => !isSystemSheet(s.title) && !isReadOnlySheet(s.title));
  const out = {
    createdAt: getTimestampVN(),
    spreadsheetId: SPREADSHEET_ID,
    sheets: []
  };

  console.log(`\nBackup ${tabs.length} tab dữ liệu (chỉ đọc Sheet):`);
  for (const sh of tabs) {
    const range = `${quoteTitle(sh.title)}!A1:AZ`;
    const [v, f] = await Promise.all([
      sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range }),
      sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID, range, valueRenderOption: 'FORMULA'
      })
    ]);
    out.sheets.push({
      title: sh.title,
      sheetId: sh.sheetId,
      values: v.data.values || [],
      formulas: f.data.values || []
    });
    console.log(`   ✓ ${sh.title}`);
  }

  const dir = path.join(__dirname, '..', 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `all-${stamp()}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2), 'utf8');
  console.log(`\n✅ Đã backup ${out.sheets.length} tab → ${path.relative(path.join(__dirname, '..'), file)}`);
})().catch(e => {
  console.error('❌ Lỗi backup:', e.message);
  process.exit(1);
});
