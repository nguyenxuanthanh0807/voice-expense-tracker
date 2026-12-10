#!/usr/bin/env node
// =====================================================
// CLEAN SHEET DATA — dọn dòng rác ở NHẬT KÝ / MỤC TIÊU
//
// Mặc định CHỈ XEM (dry-run). Thêm --yes để clear giá trị.
// Không đụng bảng chi tiêu / THÁNG 12.
// =====================================================

require('dotenv').config();
const app = require('../server');
const { SPREADSHEET_ID, LOG_SHEET, GOALS_SHEET } = require('../src/config');
const { normalizeCell } = require('../src/tables');

const YES = process.argv.includes('--yes');
const GOAL_NAME_HEADER = 'Tên mục tiêu';

function isEmpty(v) {
  return String(v == null ? '' : v).trim() === '';
}

function rowEmpty(row, from, to) {
  for (let i = from; i <= to; i++) {
    if (!isEmpty((row || [])[i])) return false;
  }
  return true;
}

(async () => {
  const sheets = app.getSheetsClient();
  const meta = await app.getSpreadsheetMeta(sheets);
  const log = meta.find(m => normalizeCell(m.title) === normalizeCell(LOG_SHEET));
  const goals = meta.find(m => normalizeCell(m.title) === normalizeCell(GOALS_SHEET));
  const ranges = [];
  let headerFix = false;

  if (log) {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${log.title}'!A1:K`
    });
    const rows = res.data.values || [];
    console.log(`\nNHẬT KÝ: ${rows.length} dòng`);
    rows.forEach((row, i) => {
      const rowNo = i + 1;
      if (rowEmpty(row, 0, 9) && !isEmpty((row || [])[10])) {
        console.log(`  dòng ${rowNo}: chỉ còn timestamp cột K -> ${row[10]}`);
        ranges.push(`'${log.title}'!A${rowNo}:K${rowNo}`);
      }
    });
  } else {
    console.log('\nNHẬT KÝ: không có tab');
  }

  if (goals) {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${goals.title}'!A1:J`
    });
    const rows = res.data.values || [];
    console.log(`\nMỤC TIÊU: ${rows.length} dòng`);
    const header = rows[0] || [];
    if (header.length > 0 && normalizeCell(header[7]) !== normalizeCell(GOAL_NAME_HEADER)) {
      console.log(`  header H1: "${header[7] || ''}" -> "${GOAL_NAME_HEADER}"`);
      headerFix = true;
    }
    rows.forEach((row, i) => {
      const rowNo = i + 1;
      if (!isEmpty((row || [])[0]) && rowEmpty(row, 1, 9)) {
        console.log(`  dòng ${rowNo}: xoá mềm chỉ còn ID -> ${row[0]}`);
        ranges.push(`'${goals.title}'!A${rowNo}:J${rowNo}`);
      }
    });
  } else {
    console.log('\nMỤC TIÊU: không có tab');
  }

  if (ranges.length === 0 && !headerFix) {
    console.log('\n✅ Không có dòng rác.');
    return;
  }

  if (!YES) {
    if (ranges.length > 0) {
      console.log(`\nDry-run: ${ranges.length} dòng sẽ được clear giá trị.`);
    }
    if (headerFix) {
      console.log(`Dry-run: header H1 sẽ đổi thành "${GOAL_NAME_HEADER}".`);
    }
    console.log('Thêm --yes để thực hiện.');
    return;
  }

  if (ranges.length > 0) {
    await sheets.spreadsheets.values.batchClear({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { ranges }
    });
  }

  if (headerFix) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${goals.title}'!H1`,
      valueInputOption: 'RAW',
      requestBody: { values: [[GOAL_NAME_HEADER]] }
    });
  }

  console.log(
    `\n✅ Đã clear ${ranges.length} dòng` +
    (headerFix ? `, đổi header H1 thành "${GOAL_NAME_HEADER}".` : '.')
  );
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message);
  process.exit(1);
});
