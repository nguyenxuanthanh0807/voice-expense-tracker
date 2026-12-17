#!/usr/bin/env node
// =====================================================
// UNHIDE MONTH — bỏ ẩn tab tháng khi đến tháng mới
//
// Xem trước:  npm run month:unhide -- --sheet "THÁNG 2-2027"
// Thực hiện:  npm run month:unhide -- --sheet "THÁNG 2-2027" --yes
// Hoặc:       npm run month:unhide -- --month 2027-02 --yes
// =====================================================
'use strict';

require('dotenv').config();
const { SPREADSHEET_ID } = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, invalidateMetaCache
} = require('../src/sheets-client');
const { normalizeCell } = require('../src/tables');
const { parseYearMonth } = require('../src/week-labels');

const APPLY = process.argv.includes('--yes');
function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1].replace(/^"|"$/g, '') : fallback;
}

(async () => {
  const wanted = arg('sheet', '');
  const ym = parseYearMonth(arg('month', ''));
  const targetTitle = wanted || (ym ? `THÁNG ${ym.month}-${ym.year}` : '');
  if (!targetTitle) {
    console.error('\n❌ Thiếu --sheet "THÁNG 2-2027" hoặc --month 2027-02.\n');
    process.exit(1);
  }
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const sh = meta.find(m => normalizeCell(m.title) === normalizeCell(targetTitle));
  if (!sh) {
    console.error(`\n❌ Không tìm thấy tab "${targetTitle}".\n`);
    process.exit(1);
  }
  if (!sh.hidden) {
    console.log(`\n✓ Tab "${sh.title}" đang hiển thị sẵn — không cần bỏ ẩn.\n`);
    return;
  }
  console.log(`\nTab "${sh.title}" (gid ${sh.sheetId}) đang ẩn.`);
  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để bỏ ẩn tab này.\n');
    return;
  }
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [{
        updateSheetProperties: {
          properties: { sheetId: sh.sheetId, hidden: false },
          fields: 'hidden'
        }
      }]
    }
  });
  invalidateMetaCache();
  console.log(`\n✅ Đã bỏ ẩn "${sh.title}". Chạy kiểm tra: npm run month:check -- --sheet "${sh.title}"\n`);
})().catch(e => {
  console.error('\n❌ Lỗi bỏ ẩn tab tháng:', e.message, '\n');
  process.exit(1);
});
