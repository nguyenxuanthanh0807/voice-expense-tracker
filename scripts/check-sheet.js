#!/usr/bin/env node
// =====================================================
// KIỂM TRA (dry-run) — KHÔNG ghi gì vào Google Sheet
// Đọc metadata thật (các Table trong sheet) rồi in ra:
//   - bảng nào được nhận diện, tên bảng như trong Sheet
//   - dòng cuối + dòng app sẽ chèn vào
//   - dòng dữ liệu mẫu app sẽ ghi
//
// Dùng:  npm run check
//        npm run check -- --sheet "THÁNG 1-2027"
//        npm run check -- --gid=1120504808
// =====================================================

require('dotenv').config();
const path = require('path');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, detectTables, buildRowValues,
  isReadOnlySheet
} = require(path.join(__dirname, '..', 'server.js'));
const { nextFreeRowBelow } = require(path.join(__dirname, '..', 'src', 'next-row'));
const { visibleSheets } = require(path.join(__dirname, '..', 'src', 'sheet-meta'));

const cell = v => (v == null ? '' : String(v)).replace(/\u00a0/g, ' ').trim();
const showRow = r => (r || []).map(cell).join(' | ').replace(/(\s*\|\s*)+$/, '') || '(trống)';
const arg = name => {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1].replace(/^"|"$/g, '') : '';
};

(async () => {
  let meta;
  try {
    meta = await getSpreadsheetMeta(getSheetsClient());
  } catch (e) {
    console.error('\n❌ Không đọc được spreadsheet:', e.message);
    console.error('   → Kiểm tra credentials.json và share Sheet cho service account.\n');
    process.exit(1);
  }

  const wantSheet = String(arg('sheet')).trim().toLowerCase();
  const wantGid = Number(arg('gid')) || 0;
  if (wantSheet || wantGid) {
    meta = meta.filter(sh => wantGid ? sh.sheetId === wantGid
      : cell(sh.title).toLowerCase() === wantSheet);
    if (meta.length === 0) {
      console.error('\n❌ Không tìm thấy tab cần kiểm tra.\n');
      process.exit(1);
    }
  } else {
    // Không chỉ định tab → bỏ tab đang ẩn trong Google Sheets (app cũng bỏ)
    meta = visibleSheets(meta);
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
      const belowRow = nextFreeRowBelow(rows, t);
      const writeRow = belowRow >= 0 ? belowRow + 1 : t.lastDataRow + 2;
      const action = belowRow >= 0 ? 'ĐIỀN VÀO DÒNG' : 'CHÈN VÀO DÒNG';
      console.log(`   header dòng ${t.headerRow + 1} | dòng cuối ${t.lastDataRow + 1} | ${action} ${writeRow}`);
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
