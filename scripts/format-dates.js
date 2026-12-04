#!/usr/bin/env node
// =====================================================
// THÊM GIỜ VÀO CỘT NGÀY của mọi bảng trong spreadsheet
//
// Google Sheets Table quy định định dạng cột: cột ngày kiểu DATE chỉ hiện ngày.
// Script này đổi cột ngày của Table từ DATE → DATE_TIME để hiện cả ngày + giờ,
// rồi đặt numberFormat cho các ô ngày nằm ngoài Table.
//
// Chỉ đổi ĐỊNH DẠNG hiển thị, KHÔNG đổi dữ liệu.
// Dùng:  npm run format-dates
// =====================================================

require('dotenv').config();
const path = require('path');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, detectTables,
  formatDateColumn, ensureDateTimeColumn
} = require(path.join(__dirname, '..', 'server.js'));

(async () => {
  const sheets = getSheetsClient();
  let meta;
  try {
    meta = await getSpreadsheetMeta(sheets);
  } catch (e) {
    console.error('\n❌ Không đọc được spreadsheet:', e.message);
    console.error('   → Kiểm tra credentials.json và share Sheet cho service account.\n');
    process.exit(1);
  }

  let cells = 0;
  const skipped = [];

  for (const sh of meta) {
    const rows = await readAllValues(sheets, sh.title);
    const tables = detectTables(rows, sh.tables || []);
    if (tables.length === 0) continue;

    // Vùng bị khoá (protected) → không sửa được định dạng, bỏ qua
    const protections = sh.protectedRanges || [];

    console.log(`\n================ ${sh.title} (gid ${sh.sheetId}) ================`);
    for (const t of tables) {
      let note = '';
      if (t.dateColType === 'DATE') {
        try {
          await ensureDateTimeColumn(sheets, sh.sheetId, t);
          note = ' → đổi cột ngày sang DATE_TIME';
        } catch (e) {
          note = ` → ⚠️ không đổi được: ${e.message}`;
        }
      } else if (t.dateColType && t.dateColType !== 'DATE_TIME') {
        note = ` → giữ nguyên (cột ngày kiểu ${t.dateColType})`;
        skipped.push(`${sh.title} / ${t.label}`);
      }

      const n = await formatDateColumn(sheets, sh.title, sh.sheetId, t, null, protections);
      cells += n;
      console.log(`▶ ${t.label}: ${n} ô${note}`);
    }
  }

  if (skipped.length) {
    console.log('\n⚠️  Không tự đổi được cột ngày của:');
    skipped.forEach(s => console.log('   - ' + s));
    console.log('   (cột đang là DROPDOWN/TEXT — đổi kiểu cột trong Sheets: chuột phải tiêu đề cột → Change type)');
  }
  console.log(`\n✅ Xong — cập nhật ${cells} ô ngày (chỉ đổi cách hiển thị, dữ liệu giữ nguyên).\n`);
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
