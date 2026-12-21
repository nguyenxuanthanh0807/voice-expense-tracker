#!/usr/bin/env node
// =====================================================
// CHECK WEEK MISMATCH — rà dòng lệch tuần trong tab tháng (CHỈ ĐỌC)
//
// Tìm các dòng có NGÀY thuộc tuần khác với bảng TUẦN đang chứa nó.
// KHÔNG sửa Sheet. Muốn sửa phải backup tab trước (npm run backup:tab).
//
// Chạy:
//   npm run check:week-mismatch
//   npm run check:week-mismatch -- --sheet "THÁNG 12"
//   npm run check:week-mismatch -- --sheet "Bản sao của THÁNG 12"
// =====================================================

require('dotenv').config();
const { getSheetsClient, getSpreadsheetMeta, readAllValues } = require('../src/sheets-client');
const { detectTables, isReadOnlySheet, isBackupSheet } = require('../src/tables');
const { weekOf } = require('../src/table-options');
const { weekOwner } = require('../src/week-labels');
const { entryDateParts, tabMonthOfTitle } = require('../src/month-tab');
const { visibleSheets } = require('../src/sheet-meta');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  const eq = process.argv.find(a => a.startsWith('--' + name + '='));
  return eq ? eq.split('=').slice(1).join('=') : fallback;
}

const pad2 = n => String(n).padStart(2, '0');

/** Các dòng lệch tuần của 1 tab: [{ row, table, week, date, dateWeek, dateMonth, dateYear }] */
function findMismatches(rows, tables, tabMonth) {
  const out = [];
  for (const t of tables) {
    const w = weekOf(t);
    if (!w) continue;
    for (let i = t.headerRow + 1; i <= t.lastDataRow; i++) {
      const row = rows[i] || [];
      const dateCell = row[t.dateCol];
      const parts = entryDateParts(dateCell, tabMonth && tabMonth.year, tabMonth);
      if (!parts) continue;
      const owner = weekOwner(parts.y, parts.m, parts.d);
      if (!owner) continue;
      const inTab = !tabMonth || (owner.month === tabMonth.month &&
        (!tabMonth.year || owner.year === tabMonth.year));
      if (!inTab || owner.week !== w) {
        out.push({
          row: i + 1, table: t.key, week: w, date: String(dateCell).trim(),
          dateWeek: owner.week, dateMonth: owner.month, dateYear: owner.year,
          wrongTab: !inTab
        });
      }
    }
  }
  return out;
}

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const wantSheet = arg('sheet');

  let targets;
  if (wantSheet) {
    const hit = meta.find(m => m.title === wantSheet);
    if (!hit) {
      console.log(`Không tìm thấy tab "${wantSheet}". Các tab có:`);
      meta.forEach(m => console.log('  -', m.title));
      process.exit(1);
    }
    targets = [hit];
  } else {
    targets = visibleSheets(meta).filter(m =>
      !isReadOnlySheet(m.title) && !isBackupSheet(m.title) && tabMonthOfTitle(m.title));
  }
  if (targets.length === 0) {
    console.log('Không có tab tháng nào để kiểm tra.');
    return;
  }

  let total = 0;
  for (const sh of targets) {
    const rows = await readAllValues(sheets, sh.title, { fresh: true });
    const tables = detectTables(rows, sh.tables || []);
    const bad = findMismatches(rows, tables, tabMonthOfTitle(sh.title));
    console.log(`\n📄 ${sh.title}: ${bad.length} dòng lệch tuần`);
    for (const b of bad) {
      const where = b.wrongTab
        ? `thuộc Tháng ${b.dateMonth}/${b.dateYear} · Tuần ${pad2(b.dateWeek)}`
        : `thuộc Tuần ${pad2(b.dateWeek)}`;
      console.log(`  dòng ${b.row} | ${b.table} (Tuần ${pad2(b.week)}) | ` +
        `ngày ${b.date} → ${where}`);
    }
    total += bad.length;
  }
  console.log(`\nTổng: ${total} dòng lệch. Script chỉ đọc — không sửa Sheet.`);
})().catch(e => {
  console.error('Lỗi:', e.message);
  process.exit(1);
});
