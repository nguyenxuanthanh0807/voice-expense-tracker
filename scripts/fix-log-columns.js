#!/usr/bin/env node
// =====================================================
// FIX LOG COLUMNS — chuyển dòng NHẬT KÝ bị ghi lệch K–U về đúng A–K
//
// Nguyên nhân: bản cũ dùng values.append; với tab có dòng trống/bảng lệch,
// Google Sheets ghi lệch 10 cột (K–U). App đã sửa cách ghi; script này dọn
// các dòng cũ.
//
// Mặc định CHỈ XEM (dry-run). Thêm --yes để ghi.
// Chỉ xử lý dòng: cột A trống + cột K là mốc thời gian dd/mm/yyyy hh:mm:ss
// Không đụng bảng chi tiêu / THÁNG 12.
// =====================================================

require('dotenv').config();
const app = require('../server');
const { SPREADSHEET_ID, LOG_SHEET } = require('../src/config');
const { normalizeCell } = require('../src/tables');

const YES = process.argv.includes('--yes');
const TS_RE = /^\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}(:\d{2})?$/;

function isEmpty(v) {
  return String(v == null ? '' : v).trim() === '';
}

(async () => {
  const sheets = app.getSheetsClient();
  const meta = await app.getSpreadsheetMeta(sheets);
  const sh = meta.find(m => normalizeCell(m.title) === normalizeCell(LOG_SHEET));
  if (!sh) {
    console.log(`Không có tab "${LOG_SHEET}".`);
    return;
  }

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sh.title}'!A1:U`
  });
  const rows = res.data.values || [];

  const moves = [];
  rows.forEach((row, i) => {
    const r = row || [];
    const a = String(r[0] == null ? '' : r[0]).trim();
    const k = String(r[10] == null ? '' : r[10]).trim();
    if (a || !TS_RE.test(k)) return;          // chỉ dòng A trống, K là thời gian
    const values = r.slice(10, 21);
    if (values.every(isEmpty)) return;
    moves.push({ row: i + 1, values });
  });

  console.log(`Dòng bị lệch (K–U): ${moves.length}`);
  moves.slice(0, 3).forEach(m =>
    console.log(`  dòng ${m.row}: ${JSON.stringify(m.values).slice(0, 90)}…`));
  if (moves.length === 0) {
    console.log('Không có gì để sửa.');
    return;
  }
  if (!YES) {
    console.log('\nĐây là DRY-RUN. Chạy lại với --yes để ghi.');
    return;
  }

  const title = sh.title;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      valueInputOption: 'RAW',
      data: moves.map(m => ({
        range: `'${title}'!A${m.row}:K${m.row}`,
        values: [m.values]
      }))
    }
  });
  await sheets.spreadsheets.values.batchClear({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      // Chỉ xoá L–U: cột K sau khi chuyển đã là "Chi tiết" hợp lệ.
      ranges: moves.map(m => `'${title}'!L${m.row}:U${m.row}`)
    }
  });

  console.log(`\nĐã chuyển ${moves.length} dòng về A–K và xoá phần thừa ở K–U.`);
})().catch((e) => {
  console.error('Lỗi:', e.message);
  process.exit(1);
});
