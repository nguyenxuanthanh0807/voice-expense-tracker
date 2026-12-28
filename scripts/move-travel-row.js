#!/usr/bin/env node
// =====================================================
// MOVE TRAVEL ROW — dời giá trị 1 dòng dữ liệu lên dòng trống phía trên
// (KHÔNG xoá dòng; chỉ ghi đè dòng đích, xoá giá trị dòng nguồn,
//  gắn lại checkbox/dropdown + nền mẫu, tô highlight dòng đích)
//
// Dùng khi hoàn tác giữa bảng tạo dòng trống làm đứt bảng (detectTables dừng
// ở dòng trống) → dời dòng phía dưới lên cho bảng liền lại.
//
// Xem trước: npm run move:travel-row -- --sheet "DU LỊCH ĐÀ LẠT" --from 36 --to 35
// Thực hiện: thêm --yes (nên backup tab trước)
// =====================================================

require('dotenv').config();
const app = require('../server');
const { SPREADSHEET_ID, HIGHLIGHT_COLOR } = require('../src/config');
const { foldVN, quoteTitle, TRAVEL_CATEGORIES } = require('../src/sheet-templates');
const { normalizeCell, colLetter } = require('../src/tables');
const { readListRule } = require('../src/column-rule');
const { setValidation } = require('../src/sheet-style');
const { clearRowHighlight, isProtectedCell } = require('../src/format');
const {
  invalidateValuesCache, invalidateValidationCache
} = require('../src/sheets-client');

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

const isEmpty = v => String(v == null ? '' : v).trim() === '';

(async () => {
  const want = arg('sheet', '');
  const from = Number(arg('from', 0));
  const to = Number(arg('to', 0));
  if (!want || !(from > 1) || !(to > 1) || from === to) {
    console.error('❌ Cần --sheet "DU LỊCH <tên>" --from <dòng nguồn> --to <dòng đích>.');
    process.exit(1);
  }
  const sheets = app.getSheetsClient();
  const meta = await app.getSpreadsheetMeta(sheets, { fresh: true });
  const m = meta.find(x => !x.hidden && foldVN(x.title).startsWith('du lich ')
    && normalizeCell(x.title) === normalizeCell(want));
  if (!m) {
    console.error(`❌ Không thấy tab "DU LỊCH <tên>" khớp "${want}".`);
    process.exit(1);
  }
  const rows = await app.readAllValues(sheets, m.title, { fresh: true });
  const tables = app.detectTables(rows, m.tables || []);
  const table = tables.find(t => t.categoryCol >= 0);
  if (!table) {
    console.error(`❌ Tab "${m.title}" không có bảng cột "Nhóm".`);
    process.exit(1);
  }
  let colCount = (table.columnNames || []).length || 6;
  while (colCount > 1 && !String(table.columnNames[colCount - 1] || '').trim()) colCount--;
  const lastCol = colLetter(colCount);
  const src = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${quoteTitle(m.title)}!A${from}:${lastCol}${from}`,
    valueRenderOption: 'UNFORMATTED_VALUE'
  });
  const srcVals = (src.data.values || [[]])[0] || [];
  if (srcVals.every(isEmpty)) {
    console.error(`❌ Dòng nguồn ${from} đang trống.`);
    process.exit(1);
  }
  const dst = rows[to - 1] || [];
  if (!dst.slice(0, colCount).every(isEmpty)) {
    console.error(`❌ Dòng đích ${to} không trống — không ghi đè.`);
    process.exit(1);
  }

  const pad = srcVals.slice();
  while (pad.length < colCount) pad.push('');
  console.log(`\nTab        : ${m.title} (gid ${m.sheetId})`);
  console.log(`Dời dòng   : ${from} → ${to}`);
  console.log('Giá trị    :', JSON.stringify(pad));
  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để ghi (nên backup tab trước).');
    return;
  }

  const targetRange = `${quoteTitle(m.title)}!A${to}:${lastCol}${to}`;
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: targetRange,
    valueInputOption: 'RAW',
    requestBody: { values: [pad] }
  });
  await sheets.spreadsheets.values.batchClear({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      ranges: [`${quoteTitle(m.title)}!A${from}:${lastCol}${from}`]
    }
  });

  const catDv = (await readListRule(sheets, SPREADSHEET_ID, m.title,
    table.categoryCol, to, to)) || {
    condition: {
      type: 'ONE_OF_LIST',
      values: TRAVEL_CATEGORIES.map(v => ({ userEnteredValue: v }))
    },
    showCustomUi: true,
    strict: false
  };
  const requests = [];
  for (const r of [to, from]) {
    if (table.payerCol >= 0) {
      requests.push(setValidation(m.sheetId, r - 1, r, table.payerCol,
        table.payerCol + 1, {
          condition: { type: 'BOOLEAN' }, showCustomUi: true, strict: true
        }));
    }
    requests.push(setValidation(m.sheetId, r - 1, r, table.categoryCol,
      table.categoryCol + 1, catDv));
  }
  const protections = m.protectedRanges || [];
  let canHighlight = true;
  for (let c = 0; c < colCount; c++) {
    if (isProtectedCell(protections, m.sheetId, to - 1, c)) canHighlight = false;
  }
  if (canHighlight) {
    requests.push({
      repeatCell: {
        range: {
          sheetId: m.sheetId, startRowIndex: to - 1, endRowIndex: to,
          startColumnIndex: 0, endColumnIndex: colCount
        },
        cell: { userEnteredFormat: { backgroundColor: HIGHLIGHT_COLOR } },
        fields: 'userEnteredFormat.backgroundColor'
      }
    });
  }
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
  try {
    await clearRowHighlight(sheets, m.title, m.sheetId, table, from - 1, protections);
  } catch (e) {
    console.warn(`Không khôi phục được nền dòng ${from}:`, e.message);
  }
  invalidateValuesCache(m.title);
  invalidateValidationCache(m.title, table.categoryCol);
  console.log(`\n✅ Đã dời dòng ${from} → ${to} (không xoá dòng; đã gắn lại checkbox/dropdown).`);
})().catch(e => { console.error(e.message); process.exit(1); });
