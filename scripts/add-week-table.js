#!/usr/bin/env node
// =====================================================
// ADD WEEK TABLE — thêm 1 bảng TỔNG CHI TUẦN vào tab tháng
//
// Copy nguyên block của bảng tuần cuối (tên + header + công thức + dòng tổng),
// chèn trước bảng kế tiếp, tạo Google Table mới và sửa công thức dòng tổng.
//
// Xem trước:  npm run add-week-table -- --sheet "THÁNG 1-2027"
// Thực hiện:  npm run add-week-table -- --sheet "THÁNG 1-2027" --yes
// Tab staging: thêm --month 2027-01
// =====================================================

require('dotenv').config();

const { SPREADSHEET_ID } = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues,
  invalidateMetaCache, invalidateValuesCache
} = require('../src/sheets-client');
const { detectTables, colLetter, normalizeCell } = require('../src/tables');
const { weekOf } = require('../src/table-options');
const { weekLabelsForMonth, parseYearMonth } = require('../src/week-labels');
const { parseMonthTab } = require('../src/month-tab');
const { protectSheet } = require('../src/protect-apply');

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

const quoteTitle = title => `'${String(title).replace(/'/g, "''")}'`;
const refName = tableName => String(tableName).replace(/\s+/g, '_');

function uniqueTableName(meta, base) {
  const used = new Set();
  for (const sh of meta) for (const t of (sh.tables || [])) used.add(t.name);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const wanted = arg('sheet', '');
  const pinnedGid = Number(process.env.SHEET_GID) || 0;
  const source = wanted
    ? meta.find(m => normalizeCell(m.title) === normalizeCell(wanted))
    : meta.find(m => m.sheetId === pinnedGid);
  if (!source) {
    console.error(`\n❌ Không tìm thấy tab "${wanted || pinnedGid}".`);
    process.exit(1);
  }

  const rows = await readAllValues(sheets, source.title, { fresh: true });
  const tables = detectTables(rows, source.tables || []);
  const weeklies = tables.filter(t => weekOf(t) > 0).sort((a, b) => a.headerRow - b.headerRow);
  if (weeklies.length === 0) {
    console.error(`\n❌ Không thấy bảng TỔNG CHI TUẦN nào trong "${source.title}".`);
    process.exit(1);
  }

  const maxWeek = Math.max(...weeklies.map(weekOf));
  const targetWeek = Number(arg('week', maxWeek + 1)) || maxWeek + 1;
  if (weeklies.some(t => weekOf(t) === targetWeek)) {
    console.error(`\n❌ Tab đã có bảng tuần ${targetWeek}.`);
    process.exit(1);
  }

  const src = weeklies[weeklies.length - 1];
  const next = tables
    .filter(t => t.headerRow > src.headerRow)
    .sort((a, b) => a.headerRow - b.headerRow)[0];
  if (!next) {
    console.error('\n❌ Không thấy bảng phía sau để chèn tuần mới (vd TIỀN CHI CỦA ANH).');
    process.exit(1);
  }

  const srcStart = src.headerRow - 1;                 // dòng tên bảng
  const srcEnd = src.endRow;                          // exclusive, gồm dòng tổng
  const count = srcEnd - srcStart;
  const insertAt = next.headerRow - 1;                // chèn trước dòng tên bảng kế
  const colStart = src.startCol || 0;
  const colEnd = colStart + ((src.columnNames || []).length || 8);
  const baseName = `TỔNG CHI TUẦN ${String(targetWeek).padStart(2, '0')}`;

  let ym = parseYearMonth(arg('month', ''));
  if (!ym) {
    const p = parseMonthTab(source.title);
    if (p && p.year) ym = { year: p.year, month: p.month };
  }
  const label = ym
    ? weekLabelsForMonth(ym.year, ym.month, Math.max(targetWeek, 5))[targetWeek - 1]
    : arg('label', '');

  console.log(`\nTab     : ${source.title}`);
  console.log(`Tuần mới: ${targetWeek} · ${label || '(giữ nhãn copy)'}`);
  console.log(`Nguồn   : ${src.label} (dòng ${srcStart + 1}-${srcEnd})`);
  console.log(`Chèn tại: dòng ${insertAt + 1} (trước ${next.label})`);
  console.log(`Table   : ${baseName}`);

  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để thêm bảng tuần.');
    console.log('KHÔNG có dữ liệu nào bị ghi.\n');
    return;
  }

  try {
    // 1) Chèn dòng trống — inheritFromBefore: true để giữ định dạng nền của bảng,
    //    sau đó copy nguyên block nguồn (PASTE_NORMAL) nên format + checkbox đi kèm.
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [{
          insertDimension: {
            range: { sheetId: source.sheetId, dimension: 'ROWS', startIndex: insertAt, endIndex: insertAt + count },
            inheritFromBefore: true
          }
        }]
      }
    });

    // 2) Copy block (tên + header + dữ liệu + tổng)
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [{
          copyPaste: {
            source: { sheetId: source.sheetId, startRowIndex: srcStart, endRowIndex: srcEnd, startColumnIndex: colStart, endColumnIndex: colEnd },
            destination: { sheetId: source.sheetId, startRowIndex: insertAt, endRowIndex: insertAt + count, startColumnIndex: colStart, endColumnIndex: colEnd },
            pasteType: 'PASTE_NORMAL',
            pasteOrientation: 'NORMAL'
          }
        }]
      }
    });

    const newHeaderRow = insertAt + 1;
    const newRangeEnd = insertAt + count;

    // 3) copyPaste tạo kèm 1 Table (tên tạm "Bảng_N") → đổi tên.
    //    Nếu không có Table (bản API khác), tạo mới bằng addTable.
    invalidateMetaCache();
    const meta2 = await getSpreadsheetMeta(sheets, { fresh: true });
    const sheet2 = meta2.find(m => m.sheetId === source.sheetId);
    const newTable = ((sheet2 && sheet2.tables) || []).find(t => t.range &&
      t.range.startRowIndex === newHeaderRow &&
      t.range.endRowIndex === newRangeEnd &&
      (t.range.startColumnIndex || 0) === colStart &&
      t.range.endColumnIndex === colEnd);
    const finalName = uniqueTableName(meta2, baseName);

    if (newTable) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{
            updateTable: {
              table: { tableId: newTable.tableId, name: finalName },
              fields: 'name'
            }
          }]
        }
      });
    } else {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{
            addTable: {
              table: {
                name: finalName,
                range: {
                  sheetId: source.sheetId,
                  startRowIndex: newHeaderRow,
                  endRowIndex: newRangeEnd,
                  startColumnIndex: colStart,
                  endColumnIndex: colEnd
                },
                columnProperties: (src.columnProperties || []).map(c => ({ ...c }))
              }
            }
          }]
        }
      });
    }

    // 4) Sửa công thức trong block mới: đổi tên bảng nguồn → tên bảng mới
    const fRes = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${quoteTitle(source.title)}!${colLetter(colStart + 1)}${insertAt + 1}:${colLetter(colEnd)}${insertAt + count}`,
      valueRenderOption: 'FORMULA'
    });
    const fRows = fRes.data.values || [];
    const srcRef = refName(src.key);
    const newRef = refName(finalName);
    const data = [];
    fRows.forEach((row, r) => {
      (row || []).forEach((v, c) => {
        if (typeof v !== 'string' || !v.startsWith('=')) return;
        if (!v.includes(srcRef)) return;
        data.push({
          range: `${quoteTitle(source.title)}!${colLetter(colStart + c + 1)}${insertAt + r + 1}`,
          values: [[v.split(srcRef).join(newRef)]]
        });
      });
    });
    if (data.length) {
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { valueInputOption: 'USER_ENTERED', data }
      });
    }

    // 4b) Xoá dữ liệu copy từ tuần nguồn trong các dòng dữ liệu của bảng mới
    //     (giữ công thức + checkbox "Ai Chi" mặc định FALSE).
    const headerNames = (fRows[1] || []).map(v => normalizeCell(v));
    const payerIdx = headerNames.findIndex(h => h === 'ai chi');
    const clears = [];
    for (let r = 2; r < fRows.length - 1; r++) {
      const row = fRows[r] || [];
      for (let c = 0; c < colEnd - colStart; c++) {
        const v = row[c];
        if (v == null || v === '') continue;
        if (typeof v === 'string' && v.startsWith('=')) continue;
        if (c === payerIdx) continue;
        clears.push({
          range: `${quoteTitle(source.title)}!${colLetter(colStart + c + 1)}${insertAt + r + 1}`,
          values: [['']]
        });
      }
    }
    if (clears.length) {
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { valueInputOption: 'RAW', data: clears }
      });
    }

    // 5) Tên bảng + nhãn cột ngày
    const headerUpdates = [{
      range: `${quoteTitle(source.title)}!A${insertAt + 1}`,
      values: [[baseName]]
    }];
    if (label) {
      headerUpdates.push({
        range: `${quoteTitle(source.title)}!${colLetter(colStart + 1)}${newHeaderRow + 1}`,
        values: [[label]]
      });
    }
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { valueInputOption: 'RAW', data: headerUpdates }
    });

    invalidateMetaCache();
    invalidateValuesCache(source.title);
    try {
      const extraEditors = String(arg('editors', '') || '').split(',').map(s => s.trim()).filter(Boolean);
      const p = await protectSheet(sheets, source.title, { extraEditors });
      if (p.added) console.log(`   Đã bổ sung ${p.added} vùng bảo vệ cho bảng mới.`);
    } catch (e) {
      console.warn('   ⚠️  Không đặt được vùng bảo vệ cho bảng mới:', e.message);
    }
    console.log(`\n✅ Đã thêm "${finalName}" vào "${source.title}".`);
    console.log(`   Kiểm tra: npm run month:check -- --sheet "${source.title}"\n`);
  } catch (e) {
    console.error('\n❌ Lỗi khi thêm bảng tuần:', e.message);
    console.error('   Nếu tab bị lệch, khôi phục từ bản backup.\n');
    process.exit(1);
  }
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
