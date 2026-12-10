#!/usr/bin/env node
// =====================================================
// FIX GOALS LAYOUT — chuẩn hoá tab MỤC TIÊU về A–J
//
// Sửa lỗi Google Sheets append ghi lệch sang I–R khi tab có dòng trống.
// Mặc định CHỈ XEM. Thêm --yes để ghi.
// =====================================================

require('dotenv').config();
const app = require('../server');
const { SPREADSHEET_ID, GOALS_SHEET } = require('../src/config');
const { normalizeCell } = require('../src/tables');

const YES = process.argv.includes('--yes');
const empty = v => String(v == null ? '' : v).trim() === '';

(async () => {
  const sheets = app.getSheetsClient();
  const meta = await app.getSpreadsheetMeta(sheets);
  const sh = meta.find(m => normalizeCell(m.title) === normalizeCell(GOALS_SHEET));
  if (!sh) {
    console.log('Không có tab MỤC TIÊU.');
    return;
  }

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sh.title}'!A1:R200`
  });
  const rows = res.data.values || [];
  const goals = [];
  const byId = new Map();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    let goal = null;
    let kind = '';

    if (!empty(r[0]) && !empty(r[1])) {
      goal = r.slice(0, 10);
      kind = 'A–J';
    } else if (empty(r[0]) && !empty(r[8]) && !empty(r[9])) {
      goal = r.slice(8, 18);
      kind = 'I–R (lệch)';
    }

    if (!goal) continue;
    while (goal.length < 10) goal.push('');
    const id = String(goal[0]).trim();
    if (!id) continue;

    if (byId.has(id)) {
      const old = byId.get(id);
      old.goal = goal;
      old.kind = kind;
    } else {
      const item = { id, goal, kind, row: i + 1 };
      byId.set(id, item);
      goals.push(item);
    }
  }

  console.log(`Tab: ${sh.title} | ${rows.length} dòng | ${goals.length} mục tiêu hợp lệ`);
  goals.forEach(g => console.log(`  dòng ${g.row}: ${g.kind} | ${g.goal[1]} | ${g.goal[2]} | ${g.goal[7] || '(không tên)'}`));

  if (!YES) {
    console.log('\nDry-run: thêm --yes để chuẩn hoá về A–J (giữ nguyên dữ liệu).');
    return;
  }

  const clearTo = Math.max(rows.length + 5, 50);
  await sheets.spreadsheets.values.batchClear({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { ranges: [`'${sh.title}'!A2:R${clearTo}`] }
  });

  if (goals.length > 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${sh.title}'!A2:J${goals.length + 1}`,
      valueInputOption: 'RAW',
      requestBody: { values: goals.map(g => g.goal) }
    });
  }

  console.log(`\n✅ Đã chuẩn hoá ${goals.length} mục tiêu về A–J.`);
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message);
  process.exit(1);
});
