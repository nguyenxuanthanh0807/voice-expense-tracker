#!/usr/bin/env node
// =====================================================
// FIX WEEK LABELS — cập nhật nhãn cột A của TỔNG CHI TUẦN 02..04
//
// TUẦN 02 = cuối tuần đầu tiên của tháng, TUẦN 03 = cuối tuần thứ 2,
// TUẦN 04 = cuối tuần thứ 3. TUẦN 01 giữ "NGÀY".
//
// Xem trước:  npm run fix:week-labels -- --sheet "THÁNG 1-2027"
// Thực hiện:  npm run fix:week-labels -- --sheet "THÁNG 1-2027" --yes
// Tab staging: thêm --month 2027-01
// =====================================================

require('dotenv').config();

const { SPREADSHEET_ID } = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, invalidateValuesCache
} = require('../src/sheets-client');
const { detectTables, colLetter, normalizeCell } = require('../src/tables');
const {
  weekLabelsForMonth, weekSectionLabel, findWeekSectionRow, parseYearMonth, MAX_WEEK,
  WEEK_TABLE_RE, ANH_TABLE_RE, WEEK_HEADING_RE, EMPTY_LABEL_RE
} = require('../src/week-labels');
const { parseMonthTab } = require('../src/month-tab');

const APPLY = process.argv.includes('--yes');
const FORCE = process.argv.includes('--force');

function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1].replace(/^"|"$/g, '');
  }
  return fallback;
}

function quoteTitle(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

const isWeekly = t => t.kind === 'expense' &&
  WEEK_TABLE_RE.test(normalizeCell(t.label + ' ' + t.key)) &&
  !ANH_TABLE_RE.test(normalizeCell(t.label + ' ' + t.key));

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });

  const wanted = arg('sheet', '');
  const pinnedGid = Number(process.env.SHEET_GID) || 0;
  const sheet = wanted
    ? meta.find(m => normalizeCell(m.title) === normalizeCell(wanted))
    : meta.find(m => m.sheetId === pinnedGid);
  if (!sheet) {
    console.error(`\n❌ Không tìm thấy tab "${wanted || pinnedGid}".`);
    process.exit(1);
  }

  let ym = parseYearMonth(arg('month', ''));
  if (!ym) {
    const p = parseMonthTab(sheet.title);
    if (p && p.year) ym = { year: p.year, month: p.month };
  }
  if (!ym) {
    console.error('\n❌ Tab này không ghi năm. Thêm --month YYYY-MM (vd --month 2027-01).');
    process.exit(1);
  }

  const rows = await readAllValues(sheets, sheet.title, { fresh: true });
  const weeklies = detectTables(rows, sheet.tables || [])
    .filter(isWeekly)
    .sort((a, b) => a.headerRow - b.headerRow);

  if (weeklies.length < 4) {
    console.error(`\n❌ Cần ít nhất 4 bảng TỔNG CHI TUẦN, chỉ thấy ${weeklies.length}.`);
    process.exit(1);
  }

  const maxWeeks = Math.min(weeklies.length, MAX_WEEK);
  const labels = weekLabelsForMonth(ym.year, ym.month, maxWeeks);
  const plan = [];
  const sectionPlan = [];
  for (let i = 0; i < maxWeeks; i++) {
    const t = weeklies[i];
    const col = t.dateCol || 0;
    const row = t.headerRow;
    const old = String((rows[row] || [])[col] == null ? '' : (rows[row] || [])[col]).trim();
    const next = labels[i];
    if (old !== next) {
      const looksHeader = !old || /^(ngày|ngay)\b/i.test(old) ||
        WEEK_HEADING_RE.test(old) || EMPTY_LABEL_RE.test(old);
      if (!looksHeader && !FORCE) {
        console.log(`   ⚠️  ${t.label}: ô ${colLetter(col + 1)}${row + 1} đang là "${old}" — bỏ qua (dùng --force để ghi đè).`);
      } else {
        plan.push({ t, col, row, old, next });
      }
    }

    // Dòng tiêu đề tuần merged nằm trên dòng tên bảng (có bảng cách 1 dòng trống)
    const sectionRow = findWeekSectionRow(rows, t.headerRow);
    if (sectionRow >= 0) {
      const oldSec = String((rows[sectionRow] || [])[0] == null ? '' : (rows[sectionRow] || [])[0]).trim();
      const nextSec = weekSectionLabel(next);
      const looksSection = !oldSec || WEEK_HEADING_RE.test(oldSec) || EMPTY_LABEL_RE.test(oldSec);
      if (oldSec !== nextSec && (looksSection || FORCE)) {
        sectionPlan.push({ t, col: 0, row: sectionRow, old: oldSec, next: nextSec });
      }
    }
  }

  console.log(`\nTab: ${sheet.title} · tháng ${ym.month}/${ym.year}`);
  if (plan.length === 0 && sectionPlan.length === 0) {
    console.log('  ✓ Nhãn tuần đã đúng, không cần sửa.\n');
    return;
  }
  for (const p of plan) {
    console.log(`   - ${p.t.label}: ${colLetter(p.col + 1)}${p.row + 1} ` +
      `${p.old ? `"${p.old}" → ` : ''}"${p.next}"`);
  }
  for (const p of sectionPlan) {
    console.log(`   - ${p.t.label}: dòng tiêu đề A${p.row + 1} ` +
      `${p.old ? `"${p.old}" → ` : ''}"${p.next}"`);
  }

  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để cập nhật nhãn.');
    console.log('KHÔNG có dữ liệu nào bị ghi.\n');
    return;
  }

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      valueInputOption: 'RAW',
      data: [...plan, ...sectionPlan].map(p => ({
        range: `${quoteTitle(sheet.title)}!${colLetter(p.col + 1)}${p.row + 1}`,
        values: [[p.next]]
      }))
    }
  });
  invalidateValuesCache(sheet.title);
  console.log(`\n✅ Đã cập nhật ${plan.length + sectionPlan.length} nhãn tuần trên "${sheet.title}".\n`);
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
