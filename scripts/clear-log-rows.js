#!/usr/bin/env node
// =====================================================
// CLEAR LOG ROWS — xoá GIÁ TRỊ các dòng chỉ định trong tab NHẬT KÝ
// (KHÔNG xoá dòng — giữ nguyên bảng/công thức)
//
// Xem trước:  npm run clear:log-rows -- --rows "330,332,333,335"
// Thực hiện:  thêm --yes
// =====================================================

require('dotenv').config();
const app = require('../server');
const { SPREADSHEET_ID, LOG_SHEET } = require('../src/config');
const { quoteTitle } = require('../src/sheet-templates');
const { invalidateValuesCache } = require('../src/sheets-client');

const APPLY = process.argv.includes('--yes');

function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1].replace(/^"|"$/g, '');
  }
  return fallback;
}

(async () => {
  const rows = String(arg('rows', '')).split(',')
    .map(s => Number(s.trim()))
    .filter(n => Number.isInteger(n) && n > 1);
  if (!rows.length) {
    console.error('❌ Thiếu --rows "330,332" (số dòng 1-based trong NHẬT KÝ).');
    process.exit(1);
  }
  const sheets = app.getSheetsClient();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${quoteTitle(LOG_SHEET)}!A1:K500`,
    valueRenderOption: 'FORMATTED_VALUE'
  });
  const all = res.data.values || [];
  const valid = rows.filter(r => r <= all.length);
  console.log(`\nNHẬT KÝ — ${valid.length} dòng sẽ xoá giá trị:`);
  valid.forEach(r => console.log(`  ${r}: ${JSON.stringify(all[r - 1] || [])}`));
  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để clear giá trị.');
    return;
  }
  if (!valid.length) {
    console.log('\n✅ Không có gì để xoá.');
    return;
  }
  await sheets.spreadsheets.values.batchClear({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      ranges: valid.map(r => `${quoteTitle(LOG_SHEET)}!A${r}:K${r}`)
    }
  });
  invalidateValuesCache(LOG_SHEET);
  console.log(`\n✅ Đã xoá giá trị ${valid.length} dòng NHẬT KÝ (không xoá dòng).`);
})().catch(e => { console.error(e.message); process.exit(1); });
