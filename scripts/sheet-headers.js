#!/usr/bin/env node
// =====================================================
// SHEET-HEADERS — chuẩn hoá phần "tiêu đề" của các Bảng trong tab tháng
//
// Vì sao cần: app Google Sheets trên Android vẽ dòng tiêu đề của Bảng rất mờ
// (chữ trắng cỡ nhỏ trên nền màu, thu nhỏ là mất chữ) và KHÔNG hiện tên bảng.
// Script này:
//   1) tô nền + chữ trắng đậm 16pt + dòng cao 44px cho dòng tiêu đề (bằng
//      format Ô thật, không phụ thuộc style của Bảng) → đọc được trên điện thoại;
//   2) chèn 1 dòng TÊN BẢNG ngay trên mỗi bảng (ngoài vùng Bảng) → thấy trên
//      điện thoại như một dòng bình thường.
//
// An toàn:
//   - Mặc định CHỈ XEM TRƯỚC; phải thêm --yes mới ghi.
//   - Idempotent: chạy lại khi đã chuẩn thì báo "không có gì để làm".
//   - KHÔNG BAO GIỜ xoá dòng. Nếu dòng ngay trên bảng đang có nội dung khác
//     thì cảnh báo và bỏ qua (không ghi đè).
//   - Không đụng công thức / structured reference của Bảng.
//
// Dùng:
//   npm run sheet-headers                                  # xem trước tab của SHEET_GID
//   npm run sheet-headers -- --sheet="THÁNG 12" --yes      # áp dụng
//   npm run sheet-headers -- --style-only                  # chỉ style tiêu đề
//   npm run sheet-headers -- --titles-only                 # chỉ chèn tên bảng
// =====================================================

require('dotenv').config();
const {
  getSheetsClient, getSpreadsheetMeta, invalidateMetaCache, readAllValues
} = require('../src/sheets-client');
const { SPREADSHEET_ID, SHEET_GID } = require('../src/config');
const { colLetter } = require('../src/tables');

const HEADER_HEIGHT = 44;   // đủ cho tiêu đề 2 dòng, đọc được khi thu nhỏ
const HEADER_FONT = 16;
const TITLE_HEIGHT = 24;
const TITLE_BG = { red: 0.94, green: 0.95, blue: 0.96 };
const TITLE_FG = { red: 0.25, green: 0.25, blue: 0.28 };
const WHITE = { red: 1, green: 1, blue: 1 };
const ERROR_RE = /#(REF|VALUE|NAME|DIV\/0|N\/A|ERROR)/;

const APPLY = process.argv.includes('--yes');
const STYLE_ONLY = process.argv.includes('--style-only');
const TITLES_ONLY = process.argv.includes('--titles-only');
const sheetArg = process.argv.find(a => a.startsWith('--sheet='));
const WANTED_SHEET = sheetArg ? sheetArg.slice('--sheet='.length).replace(/^"|"$/g, '') : null;

/** Tên hiển thị: bỏ hậu tố "_2" do nhân bản tab */
function displayName(tableName) {
  return String(tableName || '').replace(/_2$/, '');
}

function cellFormat(rowData, idx) {
  const cell = ((rowData || {}).values || [])[idx] || {};
  return cell.userEnteredFormat || {};
}

/** Dòng tiêu đề đã đúng style chưa */
function headerStyleOk(rowMeta, rowData) {
  const height = (rowMeta || {}).pixelSize;
  const f = cellFormat(rowData, 0);
  const tf = f.textFormat || {};
  return height === HEADER_HEIGHT &&
    !!f.backgroundColor &&
    f.wrapStrategy === 'WRAP' &&
    f.verticalAlignment === 'MIDDLE' &&
    tf.bold === true &&
    Number(tf.fontSize) === HEADER_FONT;
}

async function readSheetTables(sheets) {
  const res = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: 'sheets(properties(sheetId,title,index),tables(name,range,rowsProperties(headerColorStyle)))'
  });
  return res.data.sheets || [];
}

async function readFormats(sheets, title, maxRow) {
  const res = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [`'${title}'!A1:J${maxRow}`],
    includeGridData: true,
    fields: 'sheets(data(rowData(values(userEnteredFormat(backgroundColor,wrapStrategy,verticalAlignment,textFormat(foregroundColor,bold,fontSize)))),rowMetadata(pixelSize)))'
  });
  const data = ((res.data.sheets || [])[0] || {}).data || [];
  const block = data[0] || {};
  return { rowData: block.rowData || [], rowMeta: block.rowMetadata || [] };
}

/** Lập kế hoạch cho 1 bảng (không ghi gì) */
function planTable(table, values, rowData, rowMeta) {
  const r = table.range;
  const headerIdx = r.startRowIndex;
  const titleIdx = headerIdx - 1;
  const name = displayName(table.name);
  const startCol = r.startColumnIndex || 0;

  let titleAction = 'skip';
  if (!STYLE_ONLY) {
    if (titleIdx < 0) {
      titleAction = 'insert';
    } else {
      const current = String(((values[titleIdx] || [])[startCol]) || '').trim();
      if (current === name) titleAction = 'exists';
      else if (current === '') titleAction = 'insert';
      else titleAction = 'conflict';
    }
  }

  const styleNeeded = !TITLES_ONLY && !headerStyleOk(rowMeta[headerIdx], rowData[headerIdx]);
  return { table, name, headerIdx, titleIdx, startCol, titleAction, styleNeeded };
}

function styleRequests(sheetId, p) {
  const r = p.table.range;
  const color = (((p.table.rowsProperties || {}).headerColorStyle || {}).rgbColor) ||
    { red: 0.86, green: 0.25, blue: 0.55 };
  return [
    {
      updateDimensionProperties: {
        range: { sheetId, dimension: 'ROWS', startIndex: p.headerIdx, endIndex: p.headerIdx + 1 },
        properties: { pixelSize: HEADER_HEIGHT },
        fields: 'pixelSize'
      }
    },
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: p.headerIdx, endRowIndex: p.headerIdx + 1,
          startColumnIndex: r.startColumnIndex, endColumnIndex: r.endColumnIndex
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: color,
            verticalAlignment: 'MIDDLE',
            horizontalAlignment: 'LEFT',
            wrapStrategy: 'WRAP',
            textFormat: { bold: true, fontSize: HEADER_FONT, foregroundColor: WHITE }
          }
        },
        fields: 'userEnteredFormat(backgroundColor,verticalAlignment,horizontalAlignment,wrapStrategy,textFormat)'
      }
    }
  ];
}

function titleRequests(sheetId, p) {
  const r = p.table.range;
  return [
    {
      // inheritFromBefore: false vì dòng tên bảng được style lại toàn bộ ngay dưới
      insertDimension: {
        range: { sheetId, dimension: 'ROWS', startIndex: p.titleIdx, endIndex: p.titleIdx + 1 },
        inheritFromBefore: false
      }
    },
    {
      updateDimensionProperties: {
        range: { sheetId, dimension: 'ROWS', startIndex: p.titleIdx, endIndex: p.titleIdx + 1 },
        properties: { pixelSize: TITLE_HEIGHT },
        fields: 'pixelSize'
      }
    },
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: p.titleIdx, endRowIndex: p.titleIdx + 1,
          startColumnIndex: 0, endColumnIndex: (r.endColumnIndex || 0) + 1
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: TITLE_BG,
            verticalAlignment: 'MIDDLE',
            horizontalAlignment: 'LEFT',
            wrapStrategy: 'CLIP',
            textFormat: { bold: true, fontSize: 12, foregroundColor: TITLE_FG }
          }
        },
        fields: 'userEnteredFormat(backgroundColor,verticalAlignment,horizontalAlignment,wrapStrategy,textFormat)'
      }
    }
  ];
}

async function scanErrors(sheets, title) {
  const rows = await readAllValues(sheets, title, { fresh: true });
  const bad = [];
  rows.forEach((row, i) => (row || []).forEach((v, c) => {
    if (typeof v === 'string' && ERROR_RE.test(v)) bad.push(`r${i + 1}${colLetter(c + 1)}: ${v}`);
  }));
  return bad;
}

(async () => {
  const sheets = getSheetsClient();
  const allSheets = await readSheetTables(sheets);
  const target = WANTED_SHEET
    ? allSheets.find(s => s.properties.title === WANTED_SHEET)
    : allSheets.find(s => s.properties.sheetId === SHEET_GID);
  if (!target) {
    console.error(`\n❌ Không thấy tab ${WANTED_SHEET ? `"${WANTED_SHEET}"` : `gid ${SHEET_GID}`}.`);
    console.error('   Các tab:', allSheets.map(s => s.properties.title).join(' | '), '\n');
    process.exit(1);
  }

  const title = target.properties.title;
  const sheetId = target.properties.sheetId;
  const tables = (target.tables || []).filter(t => t.range);
  if (tables.length === 0) {
    console.error(`\n❌ Tab "${title}" không có Bảng (Tables) nào.\n`);
    process.exit(1);
  }

  const values = await readAllValues(sheets, title);
  const maxRow = Math.max(...tables.map(t => t.range.endRowIndex)) + 2;
  const { rowData, rowMeta } = await readFormats(sheets, title, maxRow);
  const plans = tables.map(t => planTable(t, values, rowData, rowMeta)).sort((a, b) => a.headerIdx - b.headerIdx);

  console.log(`\n▶ ${title} — ${plans.length} bảng${APPLY ? '' : ' (XEM TRƯỚC)'}\n`);
  console.log('   bảng                   dòng   tiêu đề   tên bảng');
  for (const p of plans) {
    const style = p.styleNeeded ? 'CẦN SỬA' : 'ok     ';
    const t = { insert: 'CHÈN', exists: 'đã có', conflict: 'BỎ QUA (có nội dung khác)', skip: 'bỏ qua' }[p.titleAction];
    console.log(`   ${p.name.padEnd(22)} ${String(p.headerIdx + 1).padStart(4)}   ${style}   ${t}`);
  }

  const conflicts = plans.filter(p => p.titleAction === 'conflict');
  const inserts = plans.filter(p => p.titleAction === 'insert').sort((a, b) => b.titleIdx - a.titleIdx);
  const styles = plans.filter(p => p.styleNeeded);
  const todo = inserts.length + styles.length;

  if (conflicts.length) {
    console.log('\n⚠️  Các bảng sau có nội dung ở dòng ngay trên — script KHÔNG ghi đè:');
    conflicts.forEach(p => console.log(`   - ${p.name} (dòng ${p.titleIdx + 1})`));
  }

  if (todo === 0) {
    console.log('\n✅ Không có gì để làm — tiêu đề và tên bảng đã chuẩn.\n');
    return;
  }

  if (!APPLY) {
    console.log(`\nℹ️  Sẽ sửa ${styles.length} dòng tiêu đề, chèn ${inserts.length} dòng tên bảng.`);
    console.log('   Thêm --yes để áp dụng (không xoá dòng nào).\n');
    return;
  }

  // 1) Chèn dòng tên bảng (từ dưới lên để chỉ số phía trên không lệch)
  for (const p of inserts) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { requests: titleRequests(sheetId, p) }
    });
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${title}'!${colLetter(p.startCol + 1)}${p.titleIdx + 1}`,
      valueInputOption: 'RAW',
      requestBody: { values: [[p.name]] }
    });
    console.log(`   + đã chèn tên bảng "${p.name}" (dòng ${p.titleIdx + 1})`);
  }

  // 2) Style tiêu đề — đọc lại metadata vì vừa chèn dòng làm lệch chỉ số
  if (styles.length) {
    invalidateMetaCache();
    const fresh = (await getSpreadsheetMeta(sheets, { fresh: true }))
      .find(m => m.title === title);
    const freshTables = (fresh && fresh.tables) || [];
    const requests = [];
    for (const p of styles) {
      const t = freshTables.find(x => x.name === p.table.name) || p.table;
      requests.push(...styleRequests(sheetId, { ...p, table: t, headerIdx: t.range.startRowIndex }));
    }
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { requests }
    });
    console.log(`   + đã style ${styles.length} dòng tiêu đề (${HEADER_HEIGHT}px, ${HEADER_FONT}pt)`);
  }

  // 3) Kiểm tra hậu quả
  const bad = await scanErrors(sheets, title);
  if (bad.length) {
    console.error(`\n❌ Có ${bad.length} ô lỗi sau khi sửa (kiểm tra tay):`);
    bad.slice(0, 10).forEach(b => console.error('   ' + b));
    process.exit(1);
  }
  console.log('\n✅ Xong — không có ô lỗi (#REF!/#VALUE!...).\n');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
