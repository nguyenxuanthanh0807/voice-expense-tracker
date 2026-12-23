#!/usr/bin/env node
// =====================================================
// FIX TRAVEL FORMAT — sửa các dòng du lịch bị chữ trắng/in đậm/mất checkbox
//
// Nguyên nhân: tab du lịch không có Google Sheets Table nên app cũ chèn dòng
// ngay dưới header, kế thừa format header (chữ trắng trên nền trắng) và làm
// công thức tab TỔNG KẾT bị lùi xuống dòng dưới dữ liệu.
//
// Script:
//   1) Copy format + data validation từ dòng mẫu sạch (ngay dưới dữ liệu)
//      xuống các dòng dữ liệu, giữ highlight vàng ở dòng cuối.
//   2) Sửa công thức tab TỔNG KẾT bị lệch dòng: lấy công thức mẫu từ
//      "TỔNG KẾT ĐÀ LẠT" rồi đổi tên tab dữ liệu sang tab đích.
//
// Xem trước:  npm run fix:travel-format
// Thực hiện:  npm run fix:travel-format -- --yes
// =====================================================

require('dotenv').config();
const { SPREADSHEET_ID, HIGHLIGHT_COLOR } = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues,
  invalidateMetaCache, invalidateValuesCache
} = require('../src/sheets-client');
const { detectTables, colLetter } = require('../src/tables');
const { quoteTitle, TRAVEL_CATEGORIES } = require('../src/sheet-templates');
const { rewriteSheetRefs } = require('../src/sheet-clone');
const { setValidation, repeatCell } = require('../src/sheet-style');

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

const DATA_TITLE = arg('data', 'DU LỊCH Phước hải');
const SUMMARY_TITLE = arg('summary', 'TỔNG KẾT Phước hải');
const TPL_DATA_TITLE = arg('template-data', 'DU LỊCH ĐÀ LẠT');
const TPL_SUMMARY_TITLE = arg('template-summary', 'TỔNG KẾT ĐÀ LẠT');

function stableStringify(v) {
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort()
      .map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

/** Bỏ màu nền khỏi format để so sánh / copy (tránh xung đột backgroundColorStyle) */
function stripBg(fmt) {
  const out = JSON.parse(JSON.stringify(fmt || {}));
  delete out.backgroundColor;
  delete out.backgroundColorStyle;
  return out;
}

function templateFormat(fmt) {
  const out = JSON.parse(JSON.stringify(fmt || {}));
  delete out.backgroundColorStyle;
  return out;
}

async function readRowGrid(sheets, title, row0, colCount) {
  const lastCol = colLetter(colCount);
  const range = `${quoteTitle(title)}!A${row0 + 1}:${lastCol}${row0 + 1}`;
  const res = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [range],
    includeGridData: true
  });
  const rd = ((res.data.sheets || [])[0] || {}).data?.[0]?.rowData?.[0] || {};
  return rd.values || [];
}

function rowTemplateFromCells(cells, colCount) {
  const formats = [];
  const dvs = [];
  for (let c = 0; c < colCount; c++) {
    const cell = cells[c] || {};
    formats.push(cell.userEnteredFormat || {});
    dvs.push(cell.dataValidation || null);
  }
  return { formats, dvs };
}

function findTemplateRow(table, gridRows) {
  const start = table.lastDataRow + 1;
  for (let r0 = start; r0 < gridRows.length; r0++) {
    const rd = gridRows[r0] || {};
    const vals = rd.values || [];
    const hasVal = vals.some(c => {
      const s = String(c && c.formattedValue != null ? c.formattedValue : '').trim();
      return s !== '' && !/^(true|false)$/i.test(s);
    });
    if (hasVal) break;
    const payer = vals[table.payerCol];
    const cat = vals[table.categoryCol];
    const okPayer = payer && payer.dataValidation &&
      payer.dataValidation.condition && payer.dataValidation.condition.type === 'BOOLEAN';
    const okCat = cat && cat.dataValidation &&
      cat.dataValidation.condition && cat.dataValidation.condition.type === 'ONE_OF_LIST';
    if (okPayer && okCat) return r0;
  }
  return -1;
}

async function buildSummaryChanges(sheets, summaryTitle) {
  const readFormulas = async (title) => {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${quoteTitle(title)}!A1:Z120`,
      valueRenderOption: 'FORMULA'
    });
    return res.data.values || [];
  };
  const tpl = await readFormulas(TPL_SUMMARY_TITLE);
  const cur = await readFormulas(summaryTitle);
  const changes = [];
  tpl.forEach((row, r) => {
    (row || []).forEach((v, c) => {
      if (typeof v !== 'string' || !v.startsWith('=')) return;
      const expected = rewriteSheetRefs(v, TPL_DATA_TITLE, DATA_TITLE);
      if (expected === v) return;
      const now = (cur[r] || [])[c];
      if (typeof now === 'string' && now.startsWith('=') && now !== expected) {
        changes.push({ row: r + 1, col: c, old: now, next: expected });
      }
    });
  });
  return changes;
}

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const dataMeta = meta.find(m => m.title === DATA_TITLE);
  const summaryMeta = meta.find(m => m.title === SUMMARY_TITLE);
  if (!dataMeta) throw new Error(`Không tìm thấy tab "${DATA_TITLE}".`);
  if (!summaryMeta) throw new Error(`Không tìm thấy tab "${SUMMARY_TITLE}".`);

  const rows = await readAllValues(sheets, DATA_TITLE, { fresh: true });
  const tables = detectTables(rows, dataMeta.tables || []);
  const table = tables.find(t => t.kind === 'expense') || tables[0];
  if (!table) throw new Error(`Không nhận ra bảng trong tab "${DATA_TITLE}".`);
  const colCount = table.columnNames.length;
  const dataStart0 = table.headerRow + 1;
  const dataEnd0 = table.lastDataRow;

  // Đọc grid đủ rộng để thấy dòng mẫu sạch bên dưới dữ liệu
  const gridRange = `${quoteTitle(DATA_TITLE)}!A1:${colLetter(colCount)}${dataEnd0 + 8}`;
  const gridRes = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [gridRange],
    includeGridData: true
  });
  const gridRows = ((gridRes.data.sheets || [])[0] || {}).data?.[0]?.rowData || [];

  let tplRow0 = findTemplateRow(table, gridRows);
  let tpl;
  if (tplRow0 >= 0) {
    tpl = rowTemplateFromCells((gridRows[tplRow0] || {}).values || [], colCount);
  } else {
    const cells = await readRowGrid(sheets, TPL_DATA_TITLE, 1, colCount);
    tpl = rowTemplateFromCells(cells, colCount);
    tplRow0 = null;
  }

  // Sửa cả các dòng trống bị chèn lỗi nằm giữa dữ liệu và dòng mẫu sạch
  // (vd dòng 9 đã xoá giá trị nhưng còn format header + mất validation).
  const fixEnd0 = tplRow0 != null && tplRow0 > dataEnd0 ? tplRow0 - 1 : dataEnd0;
  const badRows = [];
  for (let r0 = dataStart0; r0 <= fixEnd0; r0++) {
    const vals = (gridRows[r0] || {}).values || [];
    let bad = false;
    for (let c = 0; c < colCount; c++) {
      const cell = vals[c] || {};
      if (stableStringify(stripBg(cell.userEnteredFormat)) !==
          stableStringify(stripBg(tpl.formats[c]))) {
        bad = true;
        break;
      }
      if (c === table.payerCol || c === table.categoryCol) {
        const curDv = cell.dataValidation && cell.dataValidation.condition &&
          cell.dataValidation.condition.type;
        const wantDv = tpl.dvs[c] && tpl.dvs[c].condition &&
          tpl.dvs[c].condition.type;
        if (curDv !== wantDv) { bad = true; break; }
      }
    }
    if (bad) badRows.push(r0 + 1);
  }

  const formulaChanges = await buildSummaryChanges(sheets, SUMMARY_TITLE);
  const requests = [];

  if (badRows.length > 0) {
    for (let c = 0; c < colCount; c++) {
      requests.push(repeatCell(
        dataMeta.sheetId, dataStart0, fixEnd0 + 1, c, c + 1,
        { userEnteredFormat: templateFormat(tpl.formats[c]) }, 'userEnteredFormat'
      ));
    }
    const payerDv = tpl.dvs[table.payerCol] || {
      condition: { type: 'BOOLEAN' }, strict: true
    };
    const catDv = tpl.dvs[table.categoryCol] || {
      condition: {
        type: 'ONE_OF_LIST',
        values: TRAVEL_CATEGORIES.map(v => ({ userEnteredValue: v }))
      },
      showCustomUi: true,
      strict: false
    };
    requests.push(setValidation(
      dataMeta.sheetId, dataStart0, fixEnd0 + 1,
      table.payerCol, table.payerCol + 1, payerDv
    ));
    requests.push(setValidation(
      dataMeta.sheetId, dataStart0, fixEnd0 + 1,
      table.categoryCol, table.categoryCol + 1, catDv
    ));
    // Giữ highlight vàng ở dòng dữ liệu cuối cùng (dòng vừa ghi)
    requests.push(repeatCell(
      dataMeta.sheetId, dataEnd0, dataEnd0 + 1, 0, colCount,
      { userEnteredFormat: { backgroundColor: HIGHLIGHT_COLOR } },
      'userEnteredFormat.backgroundColor'
    ));
  }

  for (const ch of formulaChanges) {
    requests.push({
      updateCells: {
        range: {
          sheetId: summaryMeta.sheetId,
          startRowIndex: ch.row - 1, endRowIndex: ch.row,
          startColumnIndex: ch.col, endColumnIndex: ch.col + 1
        },
        rows: [{ values: [{ userEnteredValue: { formulaValue: ch.next } }] }],
        fields: 'userEnteredValue'
      }
    });
  }

  console.log(`\nTab dữ liệu   : ${DATA_TITLE} (gid ${dataMeta.sheetId})`);
  console.log(`Tab tổng kết  : ${SUMMARY_TITLE} (gid ${summaryMeta.sheetId})`);
  console.log(`Dòng dữ liệu  : ${dataStart0 + 1}–${dataEnd0 + 1} (${dataEnd0 - dataStart0 + 1} dòng)`);
  if (fixEnd0 > dataEnd0) {
    console.log(`Dòng trống lỗi: ${dataEnd0 + 2}–${fixEnd0 + 1} (sửa format/validation)`);
  }
  console.log(`Dòng mẫu sạch : ${tplRow0 != null ? tplRow0 + 1 : TPL_DATA_TITLE + ' dòng 2'}`);
  console.log(`Dòng cần sửa  : ${badRows.length ? badRows.join(', ') : 'không có'}`);
  if (formulaChanges.length) {
    console.log(`Công thức cần sửa (${formulaChanges.length}):`);
    for (const ch of formulaChanges) {
      console.log(`  ${colLetter(ch.col + 1)}${ch.row}: ${ch.old}`);
      console.log(`      → ${ch.next}`);
    }
  } else {
    console.log('Công thức cần sửa: không có');
  }

  if (requests.length === 0) {
    console.log('\nKhông cần sửa gì.\n');
    return;
  }
  if (!APPLY) {
    console.log(`\nDry-run: ${requests.length} request sẽ gửi. Thêm --yes để ghi.\n`);
    return;
  }

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
  invalidateMetaCache();
  invalidateValuesCache(DATA_TITLE);
  invalidateValuesCache(SUMMARY_TITLE);
  console.log(`\n✅ Đã sửa ${badRows.length} dòng dữ liệu + ${formulaChanges.length} ô công thức.`);
  console.log('Chạy lại lệnh không có --yes để kiểm tra còn gì cần sửa không.\n');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
