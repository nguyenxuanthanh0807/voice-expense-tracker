#!/usr/bin/env node
// =====================================================
// FIX TRAVEL SIGN — đảo dấu cột "Chênh lệch" của bảng THEO NHÓM
//
// Công thức cũ:  =C21-B21  →  Thực tế - Dự kiến  (chi nhiều thì ra số dương)
// Công thức mới: =B21-C21  →  Dự kiến - Thực tế  (dương = còn dư, âm = vượt)
//
// Chỉ đụng đúng cột D của các tab "TỔNG KẾT …" và chỉ ghi khi ô đang đúng
// dạng công thức cũ (=C<dòng>-B<dòng>). Cột B/C, quỹ, ngày đi/về giữ nguyên.
//
// Xem trước:  npm run fix:travel-sign
// Thực hiện:  npm run fix:travel-sign -- --yes
// 1 tab:      npm run fix:travel-sign -- --sheet="TỔNG KẾT ĐÀ LẠT" --yes
// =====================================================

require('dotenv').config();
const path = require('path');
const {
  getSheetsClient, getSpreadsheetMeta
} = require(path.join(__dirname, '..', 'server.js'));
const { invalidateValuesCache } = require('../src/sheets-client');
const { flipDiffFormula, foldVN } = require('../src/sheet-templates');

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

const ONLY_SHEET = arg('sheet', null);
const MAX_ROWS = 200;

/** Đọc công thức (không phải giá trị) của vùng A1:E<MAX_ROWS> */
async function readFormulas(sheets, title) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: process.env.SPREADSHEET_ID,
    range: `'${title}'!A1:E${MAX_ROWS}`,
    valueRenderOption: 'FORMULA'
  });
  return res.data.values || [];
}

(async () => {
  const sheets = getSheetsClient();

  let meta;
  try {
    meta = await getSpreadsheetMeta(sheets, { fresh: true });
  } catch (e) {
    console.error('\n❌ Không đọc được spreadsheet:', e.message, '\n');
    process.exit(1);
  }

  // Chỉ tab TỔNG KẾT (app coi là chỉ đọc, đây là script bảo trì chạy tay)
  let targets = meta.filter(m => foldVN(m.title).startsWith('tong ket'));
  if (ONLY_SHEET) {
    const want = ONLY_SHEET.trim();
    const hit = targets.find(m => m.title === want);
    if (!hit) {
      const list = targets.map(t => t.title).join(', ') || 'không có';
      console.error(`\n❌ Không thấy tab "${want}". Tab tổng kết hiện có: ${list}\n`);
      process.exit(1);
    }
    targets = [hit];
  }
  if (targets.length === 0) {
    console.log('\nKhông có tab TỔNG KẾT nào để sửa.\n');
    return;
  }

  const pending = [];
  for (const sh of targets) {
    const rows = await readFormulas(sheets, sh.title);
    const changes = [];
    rows.forEach((cells, i) => {
      const next = flipDiffFormula((cells || [])[3]);
      if (next) changes.push({ row: i + 1, old: String(cells[3]).trim(), next });
    });

    console.log(`\n${sh.title} (gid ${sh.sheetId})`);
    if (changes.length === 0) {
      console.log('  ✓ Không có ô Chênh lệch nào cần đổi.');
      continue;
    }
    for (const c of changes) {
      console.log(`  D${c.row}  ${c.old}  →  ${c.next}`);
    }
    pending.push(...changes.map(c => ({ title: sh.title, ...c })));
  }

  if (pending.length === 0) {
    console.log('\nKhông cần sửa gì.\n');
    return;
  }

  if (!APPLY) {
    console.log(`\nDry-run: ${pending.length} ô sẽ đổi. Thêm --yes để ghi.\n`);
    return;
  }

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: process.env.SPREADSHEET_ID,
    requestBody: {
      valueInputOption: 'USER_ENTERED',
      data: pending.map(c => ({
        range: `'${c.title}'!D${c.row}`,
        values: [[c.next]]
      }))
    }
  });

  // Xoá cache đọc để dashboard/stats thấy số mới ngay
  for (const title of new Set(pending.map(c => c.title))) {
    invalidateValuesCache(title);
  }
  console.log(`\n✅ Đã sửa ${pending.length} ô.`);

  // Đọc lại để chắc chắn không còn ô nào dạng cũ
  const titles = [...new Set(pending.map(c => c.title))];
  for (const title of titles) {
    const rows = await readFormulas(sheets, title);
    const left = rows.filter(cells => flipDiffFormula((cells || [])[3])).length;
    console.log(left === 0
      ? `  ✓ ${title}: không còn ô dạng cũ.`
      : `  ⚠ ${title}: còn ${left} ô chưa đổi, chạy lại script.`);
  }
  console.log('');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
