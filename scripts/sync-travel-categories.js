#!/usr/bin/env node
// =====================================================
// SYNC TRAVEL CATEGORIES — bù nhóm thiếu vào tab TỔNG KẾT <tên>
//
// So danh sách nhóm trong dropdown cột Nhóm của tab "DU LỊCH <tên>" với bảng
// THEO NHÓM của tab "TỔNG KẾT <tên>"; nhóm nào thiếu thì thêm dòng + nới
// vùng Tổng cộng + nối dropdown Kế hoạch chi tiết (idempotent).
//
// Mặc định CHỈ XEM. Thêm --yes mới ghi (backup tab TỔNG KẾT trước).
//   npm run sync:travel-categories
//   npm run sync:travel-categories -- --sheet "DU LỊCH ĐÀ LẠT" --yes
// =====================================================

require('dotenv').config();
const app = require('../server');
const { SPREADSHEET_ID } = require('../src/config');
const { foldVN, quoteTitle } = require('../src/sheet-templates');
const { normalizeCell } = require('../src/tables');
const { readListRule } = require('../src/column-rule');
const {
  scanSummary, findSummaryMeta, syncMissingCategories
} = require('../src/travel-summary');

const APPLY = process.argv.includes('--yes');

function arg(name, fallback) {
  const idx = process.argv.indexOf('--' + name);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1].replace(/^"|"$/g, '');
  }
  return fallback;
}

(async () => {
  const sheets = app.getSheetsClient();
  const meta = await app.getSpreadsheetMeta(sheets, { fresh: true });
  const want = arg('sheet', null);
  const list = meta.filter(m => !m.hidden && foldVN(m.title).startsWith('du lich ')
    && (!want || normalizeCell(m.title) === normalizeCell(want)));
  if (list.length === 0) {
    console.error('❌ Không thấy tab "DU LỊCH <tên>"' + (want ? ` khớp "${want}"` : '') + '.');
    process.exit(1);
  }

  let missingTotal = 0;
  for (const m of list) {
    const rows = await app.readAllValues(sheets, m.title, { fresh: true });
    const tables = app.detectTables(rows, m.tables || []);
    const table = tables.find(t => t.categoryCol >= 0);
    if (!table) {
      console.log(`\n- ${m.title}: không có cột "Nhóm"`);
      continue;
    }
    const sumMeta = findSummaryMeta(meta, m.title);
    if (!sumMeta) {
      console.log(`\n- ${m.title}: không có tab TỔNG KẾT tương ứng`);
      continue;
    }
    const dv = await readListRule(sheets, SPREADSHEET_ID, m.title, table.categoryCol);
    const opts = dv ? ((dv.condition && dv.condition.values) || [])
      .map(v => String((v && v.userEnteredValue) || '').trim()).filter(Boolean) : [];
    const sumRes = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${quoteTitle(sumMeta.title)}!A1:M200`,
      valueRenderOption: 'FORMULA'
    });
    const sumRows = sumRes.data.values || [];
    const scan = scanSummary(sumRows);
    if (!scan.totalRow) {
      console.log(`\n- ${m.title}: tab "${sumMeta.title}" không có bảng THEO NHÓM`);
      continue;
    }
    const have = [];
    for (let r = scan.catHeaderRow + 1; r < scan.totalRow; r++) {
      const v = String(((sumRows[r - 1] || [])[0]) || '').trim();
      if (v) have.push(v);
    }
    const missing = opts.filter(o => !have.some(h => normalizeCell(h) === normalizeCell(o)));
    console.log(`\n📋 ${m.title} → ${sumMeta.title}`);
    console.log('   dropdown :', opts.join(', ') || '(trống)');
    console.log('   tổng kết:', have.join(', ') || '(trống)');
    console.log('   thiếu    :', missing.length ? missing.join(', ') : '(không)');
    if (APPLY && missing.length) {
      const res = await syncMissingCategories(sheets, meta, SPREADSHEET_ID,
        m.title, table.categoryCol);
      console.log('   ✅ đã thêm:', res.added.join(', ') || '(không)');
    }
    missingTotal += missing.length;
  }

  if (!APPLY && missingTotal > 0) {
    console.log('\nChạy lại với --yes để ghi (nên backup tab TỔNG KẾT trước).');
  } else if (APPLY) {
    console.log('\n✅ Xong (chỉ đọc tab dữ liệu, chỉ thêm dòng nhóm còn thiếu ở tab tổng kết).');
  }
})().catch(e => { console.error(e.message); process.exit(1); });
