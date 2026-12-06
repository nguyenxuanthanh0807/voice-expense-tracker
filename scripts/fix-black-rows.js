#!/usr/bin/env node
// =====================================================
// Dọn các dòng bị TÔ ĐEN trong Sheet
//
// Nguyên nhân: code cũ xoá màu highlight bằng `backgroundColor: {}` (object rỗng).
// Sheets hiểu object rỗng = đen (0,0,0) → dòng vừa hết highlight thành nền đen.
// Bug này đã được sửa ở server.js (dùng NO_FILL_COLOR = trắng), script này chỉ
// dọn hậu quả: tìm các ô nền đen và trả về nền trắng.
//
// Xem trước:  npm run fix-black-rows
// Thực hiện:  npm run fix-black-rows -- --yes
// 1 sheet:    npm run fix-black-rows -- --sheet="TỔNG KẾT" --yes
// =====================================================

require('dotenv').config();
const path = require('path');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, colLetter
} = require(path.join(__dirname, '..', 'server.js'));

const APPLY = process.argv.includes('--yes');
const sheetArg = process.argv.find(a => a.startsWith('--sheet='));
const ONLY_SHEET = sheetArg ? sheetArg.slice('--sheet='.length).replace(/^"|"$/g, '') : null;

/** Nền gần như đen (0,0,0)? */
function isBlack(bg) {
  if (!bg) return false;
  const t = 0.08;
  return (bg.red || 0) <= t && (bg.green || 0) <= t && (bg.blue || 0) <= t;
}

/** Các đoạn cột đen liên tiếp trong 1 dòng: [{start, end}] (0-based, end exclusive) */
function blackRuns(values) {
  const runs = [];
  let cur = null;
  (values || []).forEach((c, i) => {
    const black = isBlack(c && c.userEnteredFormat && c.userEnteredFormat.backgroundColor);
    if (black) {
      if (!cur) cur = { start: i, end: i + 1 };
      else cur.end = i + 1;
    } else if (cur) {
      runs.push(cur);
      cur = null;
    }
  });
  if (cur) runs.push(cur);
  return runs;
}

(async () => {
  const sheets = getSheetsClient();
  let meta;
  try {
    meta = await getSpreadsheetMeta(sheets);
  } catch (e) {
    console.error('\n❌ Không đọc được spreadsheet:', e.message, '\n');
    process.exit(1);
  }

  let totalRows = 0;

  for (const sh of meta) {
    if (ONLY_SHEET && sh.title !== ONLY_SHEET) continue;

    const rows = await readAllValues(sheets, sh.title);
    if (rows.length === 0) continue;
    const to = rows.length;

    const res = await sheets.spreadsheets.get({
      spreadsheetId: process.env.SPREADSHEET_ID,
      ranges: [`'${sh.title}'!A1:J${to}`],
      includeGridData: true,
      fields: 'sheets(data(rowData(values(userEnteredFormat.backgroundColor))))'
    });
    const rowData = ((res.data.sheets || [])[0] || {}).data?.[0]?.rowData || [];

    const requests = [];
    const hitRows = [];
    rowData.forEach((rd, i) => {
      const runs = blackRuns((rd && rd.values) || []);
      if (runs.length === 0) return;
      const row1 = i + 1;                    // 1-based để in ra
      hitRows.push({ row1, cols: runs.map(r => `${colLetter(r.start + 1)}..${colLetter(r.end)}`).join(', ') });
      runs.forEach(r => requests.push({
        repeatCell: {
          range: {
            sheetId: sh.sheetId,
            startRowIndex: i, endRowIndex: i + 1,
            startColumnIndex: r.start, endColumnIndex: r.end
          },
          cell: { userEnteredFormat: { backgroundColor: { red: 1, green: 1, blue: 1 } } },
          fields: 'userEnteredFormat.backgroundColor'
        }
      }));
    });

    if (hitRows.length === 0) continue;

    console.log(`\n▶ ${sh.title}: ${hitRows.length} dòng bị tô đen`);
    hitRows.slice(0, 40).forEach(h => console.log(`   dòng ${h.row1}  (cột ${h.cols})`));
    if (hitRows.length > 40) console.log(`   ... và ${hitRows.length - 40} dòng nữa`);

    totalRows += hitRows.length;

    if (!APPLY) {
      console.log('   (xem trước — chạy lại với --yes để tô lại nền trắng)');
      continue;
    }

    for (let i = 0; i < requests.length; i += 100) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: process.env.SPREADSHEET_ID,
        requestBody: { requests: requests.slice(i, i + 100) }
      });
    }
    console.log(`   ✅ đã tô lại nền trắng ${hitRows.length} dòng`);
  }

  if (totalRows === 0) {
    console.log('\n✅ Không có dòng nào bị tô đen.\n');
  } else if (!APPLY) {
    console.log(`\nℹ️  ${totalRows} dòng cần dọn. Thêm --yes để thực hiện.\n`);
  } else {
    console.log(`\n✅ Đã dọn ${totalRows} dòng.\n`);
  }
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
