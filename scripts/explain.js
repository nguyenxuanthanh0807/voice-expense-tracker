#!/usr/bin/env node
// =====================================================
// EXPLAIN — giải thích cách app hiểu 1 tab của Sheet (CHỈ ĐỌC)
//
// In ra: bảng nào được nhận diện, cột nào là ngày/tiền/ghi chú,
// và dòng app SẼ ghi nếu thêm 1 khoản.
//
// Chạy:
//   npm run explain -- --sheet "THÁNG 12"
//   npm run explain -- --sheet "Bản sao của THÁNG 12" --table "TỔNG CHI TUẦN 04_2"
//   npm run explain -- --sheet "..." --table "..." --note "mì cay" --amount 50000
// =====================================================

require('dotenv').config();
const { formatNumber } = require('../shared/format');
const app = require('../server');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  const eq = process.argv.find(a => a.startsWith('--' + name + '='));
  return eq ? eq.split('=').slice(1).join('=') : fallback;
}

(async () => {
  const sheets = app.getSheetsClient();
  const meta = await app.getSpreadsheetMeta(sheets, { fresh: true });
  if (meta.length === 0) return console.log('Spreadsheet không có tab nào.');

  const wantSheet = arg('sheet');
  const wantTable = arg('table');
  const note = arg('note', 'mì cay');
  const amount = Number(arg('amount', 50000));

  const sheet = wantSheet
    ? meta.find(m => app.normalizeCell(m.title) === app.normalizeCell(wantSheet))
    : meta[0];
  if (!sheet) {
    console.log(`Không tìm thấy tab "${wantSheet}". Các tab có:`);
    meta.forEach(m => console.log('  -', m.title, `(gid ${m.sheetId})`));
    process.exit(1);
  }

  console.log(`\n📄 Tab: ${sheet.title} (gid ${sheet.sheetId}, ${sheet.rowCount} dòng)`);
  if (app.isSystemSheet(sheet.title)) {
    console.log('⚠️  Đây là tab HỆ THỐNG — app không cho ghi chi tiêu vào tab này.');
  }

  const rows = await app.readAllValues(sheets, sheet.title);
  const tables = app.detectTables(rows, sheet.tables || []);
  if (tables.length === 0) {
    console.log('\n❌ Không nhận ra bảng nào.');
    console.log('   Nguyên nhân thường gặp: cột tiêu đề không có "ngày"/"tháng"/"chi phí"/"thu nhập".');
    console.log('   Xem src/tables.js (isTableHeaderRow) hoặc docs/TROUBLESHOOTING.md.');
    return;
  }

  const name = (t, i) => {
    const c = String((t.columnNames || [])[i] || '').trim();
    return c ? `"${c}"` : `(cột ${app.colLetter(i + 1)} trống tên)`;
  };

  for (const t of tables) {
    console.log(`\n▶ ${t.key}`);
    console.log(`   header dòng ${t.headerRow + 1} · dữ liệu tới dòng ${t.lastDataRow + 1}` +
      ` · ${t.columnNames.length} cột · loại ${t.kind}` + (t.isTable ? ' · Google Sheets Table' : ''));
    console.log('   cột:');
    t.columnNames.forEach((c, i) => {
      const marks = [];
      if (i === t.dateCol) marks.push('NGÀY');
      if (i === t.amountCol) marks.push('TIỀN');
      if (i === t.noteCol) marks.push('GHI CHÚ');
      if (t.hasEmCol && i === t.emCol) marks.push('EM TRẢ');
      if (t.hasAnhCol && i === t.anhCol) marks.push('ANH TRẢ');
      console.log(`     ${app.colLetter(i + 1)}. ${c || '(trống)'}${marks.length ? '   ← ' + marks.join(', ') : ''}`);
    });

    const notes = [];
    notes.push(`cột ngày = ${name(t, t.dateCol)} (quy tắc: tên "ngày"/"tháng", không có thì cột A)`);
    if (t.amountCol >= 0) notes.push(`cột tiền = ${name(t, t.amountCol)} (quy tắc: tên chứa "tiền chi")`);
    else notes.push('cột tiền = (không có) → tiền sẽ gộp vào ghi chú');
    notes.push(`cột ghi chú = ${name(t, t.noteCol)}`);
    if (t.dateColType) notes.push(`kiểu cột ngày = ${t.dateColType}`);
    if (t.amountColType) notes.push(`kiểu cột tiền = ${t.amountColType}`);
    notes.forEach(n => console.log('   · ' + n));

    if (!wantTable || app.normalizeCell(t.key) === app.normalizeCell(wantTable)) {
      const values = app.buildRowValues(t, { date: app.getTodayVN(), note, amount });
      const shown = values.map((v, i) => `${app.colLetter(i + 1)}${t.headerRow + 2}=${JSON.stringify(v)}`);
      console.log(`   → nếu thêm "${note}" ${formatNumber(amount)}đ, app sẽ ghi:`);
      console.log('     ' + shown.join('  '));
    }
  }
  console.log('');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
