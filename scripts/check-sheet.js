#!/usr/bin/env node
// =====================================================
// KIỂM TRA (dry-run) — KHÔNG ghi gì vào Google Sheet
// Đọc metadata thật (các Table trong sheet) rồi in ra:
//   - bảng nào được nhận diện, tên bảng như trong Sheet
//   - dòng cuối + dòng app sẽ chèn vào
//   - dòng dữ liệu mẫu app sẽ ghi
//
// Dùng:  npm run check
// =====================================================

require('dotenv').config();
const path = require('path');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, detectTables, buildRowValues,
  isReadOnlySheet
} = require(path.join(__dirname, '..', 'server.js'));

const cell = v => (v == null ? '' : String(v)).replace(/\u00a0/g, ' ').trim();
const showRow = r => (r || []).map(cell).join(' | ').replace(/(\s*\|\s*)+$/, '') || '(trống)';

(async () => {
  let meta;
  try {
    meta = await getSpreadsheetMeta(getSheetsClient());
  } catch (e) {
    console.error('\n❌ Không đọc được spreadsheet:', e.message);
    console.error('   → Kiểm tra credentials.json và share Sheet cho service account.\n');
    process.exit(1);
  }

  for (const sh of meta) {
    if (isReadOnlySheet(sh.title)) {
      console.log(`\n================ ${sh.title} (gid ${sh.sheetId}) ================`);
      console.log('  (tab chỉ đọc — bỏ qua)');
      continue;
    }
    const rows = await readAllValues(getSheetsClient(), sh.title);
    const tables = detectTables(rows, sh.tables || []);

    console.log(`\n================ ${sh.title} (gid ${sh.sheetId}) ================`);
    console.log(`Table trong Sheet: ${(sh.tables || []).length} | Nhận diện: ${tables.length}`);

    for (const s of (tables.skipped || [])) {
      console.log(`  ⚠️  Bỏ qua "${s.name}": ${s.reason}`);
    }

    if (tables.length === 0) {
      console.log('  (không có bảng nào)');
      continue;
    }

    for (const t of tables) {
      console.log(`\n▶ ${t.label}`);
      console.log(`   key=${t.key}  kind=${t.kind}  ${t.isTable ? '(Google Sheets Table)' : '(tự nhận diện)'}`);
      console.log(`   header dòng ${t.headerRow + 1} | dòng cuối ${t.lastDataRow + 1} | CHÈN VÀO DÒNG ${t.lastDataRow + 2}`);
      console.log(`   cột: ${t.columnNames.slice(0, 7).join(' | ')}`);
      console.log(`   trên : ${showRow(rows[t.lastDataRow]).slice(0, 95)}`);
      console.log(`   dưới : ${showRow(rows[t.lastDataRow + 1]).slice(0, 95)}`);

      const v = buildRowValues(t, { date: '', amount: 50000, note: 'mì cay' });
      console.log(`   dòng sẽ ghi: ${JSON.stringify(v)}`);
    }
  }

  console.log('\n✅ Xong — KHÔNG có dữ liệu nào bị ghi vào Sheet.\n');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
