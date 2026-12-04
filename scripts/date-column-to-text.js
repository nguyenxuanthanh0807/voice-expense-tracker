#!/usr/bin/env node
// =====================================================
// Đổi cột ngày kiểu DROPDOWN → TEXT
//
// Với bảng mà cột ngày là dropdown (vd cột "Tháng" chứa nhãn tuần 21-22/11),
// ngày do app ghi vào sẽ hiện thành số serial (46359,64861).
// Script này:
//   1) đổi kiểu cột sang TEXT (bỏ dropdown),
//   2) ghi lại các ô ngày thành chuỗi "d/m/yyyy hh:mm" (không đổi nội dung).
//
// Xem trước:  npm run date-column-text
// Thực hiện:  npm run date-column-text -- --yes
// =====================================================

require('dotenv').config();
const path = require('path');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, detectTables, serialToVN, colLetter
} = require(path.join(__dirname, '..', 'server.js'));

const APPLY = process.argv.includes('--yes');

/** Serial / giá trị thô → chuỗi ngày giờ đọc được */
function toDateText(v) {
  if (typeof v === 'number') {
    const s = serialToVN(v);
    return v % 1 === 0 ? s.replace(' 00:00', '') : s;
  }
  return v == null ? '' : String(v);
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

  let count = 0;
  for (const sh of meta) {
    const rows = await readAllValues(sheets, sh.title);
    const tables = detectTables(rows, sh.tables || []);

    for (const t of tables) {
      if (t.dateColType !== 'DROPDOWN') continue;

      const col = t.dateCol || 0;
      const dc = colLetter(col + 1);

      // Dòng cuối thật sự có dữ liệu trong cột này (trong phạm vi Table)
      const apiT = (sh.tables || []).find(x => x.tableId === t.tableId);
      const endRow = apiT ? apiT.range.endRowIndex : t.lastDataRow + 1;
      let last = t.lastDataRow;
      for (let i = t.headerRow + 1; i < endRow; i++) {
        if (String((rows[i] || [])[col] || '').trim() !== '') last = i;
      }
      const from = t.headerRow + 2;   // 1-based
      const to = last + 1;            // 1-based

      console.log(`\n▶ ${sh.title} / ${t.label}`);
      console.log(`   cột ${dc}: DROPDOWN → TEXT, ghi lại dòng ${from}..${to}`);
      if (!APPLY) {
        console.log('   (xem trước — chạy lại với --yes để thực hiện)');
        continue;
      }

      // 1) Đọc giá trị TRƯỚC khi đổi kiểu cột (sau khi đổi sang TEXT, số sẽ bị thành chuỗi)
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId: process.env.SPREADSHEET_ID,
        range: `'${sh.title}'!${dc}${from}:${dc}${to}`,
        valueRenderOption: 'UNFORMATTED_VALUE'
      });
      const values = (res.data.values || []).map(r => [toDateText((r || [])[0])]);

      // 2) Đổi kiểu cột sang TEXT (bỏ rule dropdown của cột này)
      const props = (t.columnProperties || []).map((p, i) => ({
        ...p,
        columnIndex: p.columnIndex == null ? i : p.columnIndex
      }));
      const target = props.find(p => p.columnIndex === (col - t.startCol));
      if (target) {
        target.columnType = 'TEXT';
        delete target.dataValidationRule;
      }
      try {
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId: process.env.SPREADSHEET_ID,
          requestBody: {
            requests: [{
              updateTable: {
                table: { tableId: t.tableId, columnProperties: props },
                fields: 'columnProperties'
              }
            }]
          }
        });
      } catch (e) {
        console.log(`   ⚠️  bỏ qua (không sửa được): ${e.message}`);
        continue;
      }

      // 3) Ghi lại các ô ngày thành chữ (RAW để Sheet không đổi thành số)
      await sheets.spreadsheets.values.update({
        spreadsheetId: process.env.SPREADSHEET_ID,
        range: `'${sh.title}'!${dc}${from}:${dc}${to}`,
        valueInputOption: 'RAW',
        requestBody: { values }
      });

      count++;
      console.log('   ✅ xong');
    }
  }

  if (!APPLY) {
    console.log('\nℹ️  Chưa thay đổi gì. Thêm --yes để thực hiện.\n');
  } else {
    console.log(`\n✅ Đã xử lý ${count} bảng.\n`);
  }
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
