#!/usr/bin/env node
// =====================================================
// SYNC MONTH FORMAT — lấy 1 tab tháng làm chuẩn, tạo lại các tháng khác
//
// Duplicate nguyên tab nguồn (format, merge, Table, công thức, dòng tiêu đề
// tuần), xoá tab đích cũ (đang trống), rồi cập nhật nhãn tuần theo tháng.
//
// Xem trước:  npm run sync-month-format -- --from "THÁNG 1-2027"
// Thực hiện:  npm run sync-month-format -- --from "THÁNG 1-2027" --yes
// =====================================================

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { SPREADSHEET_ID } = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues,
  invalidateMetaCache, invalidateValuesCache
} = require('../src/sheets-client');
const { detectTables, colLetter, normalizeCell } = require('../src/tables');
const { weekOf } = require('../src/table-options');
const {
  weekLabelsForMonth, weekSectionLabel, findWeekSectionRow, parseYearMonth,
  weekRanges, MAX_WEEK
} = require('../src/week-labels');
const { parseMonthTab } = require('../src/month-tab');
const { protectSheet } = require('../src/protect-apply');
const { getTimestampVN, getTodayVN, getTimeWithSecondsVN } = require('../src/time');

const APPLY = process.argv.includes('--yes');
const ALLOW_DATA = process.argv.includes('--allow-data');

function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1].replace(/^"|"$/g, '');
  }
  return fallback;
}

const quoteTitle = title => `'${String(title).replace(/'/g, "''")}'`;
const safeName = title => String(title).replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, '-').slice(0, 80);

function stamp() {
  const [d, m, y] = getTodayVN().split('/');
  const t = getTimeWithSecondsVN().slice(0, 5).replace(':', '');
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}-${t}`;
}

/** Dump values/formulas 1 tab ra backups/ (trước khi xoá) */
async function snapshot(sheets, sheet) {
  const range = `${quoteTitle(sheet.title)}!A1:AZ`;
  const [v, f] = await Promise.all([
    sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range }),
    sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range, valueRenderOption: 'FORMULA' })
  ]);
  const file = path.join(__dirname, '..', 'backups', `${safeName(sheet.title)}-${stamp()}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    createdAt: getTimestampVN(),
    source: { title: sheet.title, sheetId: sheet.sheetId },
    values: v.data.values || [],
    formulas: f.data.values || []
  }, null, 2), 'utf8');
  return file;
}

/** Data cập nhật nhãn header + dòng tiêu đề tuần (dựa layout tab nguồn) */
function labelUpdates(targetTitle, sourceRows, weeklies, year, month) {
  const labels = weekLabelsForMonth(year, month, MAX_WEEK);
  const data = [];
  for (let i = 0; i < weeklies.length; i++) {
    const t = weeklies[i];
    const col = t.dateCol || 0;
    const label = labels[i] || '';
    data.push({
      range: `${quoteTitle(targetTitle)}!${colLetter(col + 1)}${t.headerRow + 1}`,
      values: [[label]]
    });
    const sectionRow = findWeekSectionRow(sourceRows, t.headerRow);
    if (sectionRow >= 0) {
      data.push({
        range: `${quoteTitle(targetTitle)}!A${sectionRow + 1}`,
        values: [[weekSectionLabel(label)]]
      });
    }
  }
  return data;
}

(async () => {
  const sheets = getSheetsClient();
  let meta = await getSpreadsheetMeta(sheets, { fresh: true });

  const from = arg('from', '');
  const source = from
    ? meta.find(m => normalizeCell(m.title) === normalizeCell(from))
    : null;
  if (!source) {
    console.error('\n❌ Thiếu/tim không thấy tab nguồn. Ví dụ: --from "THÁNG 1-2027"');
    process.exit(1);
  }

  const parsed = parseMonthTab(source.title);
  const yearArg = String(arg('year', '')).trim();
  const year = /^\d{4}$/.test(yearArg)
    ? Number(yearArg)
    : ((parseYearMonth(yearArg) || {}).year || (parsed && parsed.year));
  if (!year) {
    console.error('\n❌ Không xác định được năm. Thêm --year 2027.');
    process.exit(1);
  }

  const sourceRows = await readAllValues(sheets, source.title, { fresh: true });
  const sourceTables = detectTables(sourceRows, source.tables || []);
  const weeklies = sourceTables.filter(t => weekOf(t) > 0).sort((a, b) => a.headerRow - b.headerRow);
  let needWeeks = 5;
  for (let m = 1; m <= 12; m++) needWeeks = Math.max(needWeeks, weekRanges(year, m).length);
  if (weeklies.length < needWeeks) {
    console.error(`\n❌ Tab nguồn cần ${needWeeks} bảng TỔNG CHI TUẦN (tháng nhiều tuần nhất), hiện có ${weeklies.length}.`);
    console.error(`   Thêm bảng tuần: npm run add-week-table -- --sheet "${source.title}" --yes`);
    process.exit(1);
  }
  const dataRows = sourceTables.reduce((n, t) => n + (t.dataRows || 0), 0);
  if (dataRows > 0 && !ALLOW_DATA) {
    console.error(`\n❌ Tab nguồn đang có ${dataRows} dòng dữ liệu — không auto copy.`);
    console.error('   Xoá dữ liệu hoặc thêm --allow-data nếu chắc chắn.');
    process.exit(1);
  }

  console.log(`\nNguồn: ${source.title} (gid ${source.sheetId}) · năm ${year}`);
  console.log(`Bảng tuần: ${weeklies.length} · dữ liệu: ${dataRows} dòng`);

  const jobs = [];
  for (let month = 1; month <= 12; month++) {
    const title = `THÁNG ${month}-${year}`;
    if (normalizeCell(title) === normalizeCell(source.title)) continue;
    const existing = meta.find(m => normalizeCell(m.title) === normalizeCell(title));
    jobs.push({ month, title, existing });
    console.log(`   - ${title}: ${existing ? 'xoá tab cũ → tạo lại từ nguồn' : 'tạo mới'}`);
  }

  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để tạo lại các tab.');
    console.log('KHÔNG có dữ liệu nào bị ghi.\n');
    return;
  }

  let done = 0;
  for (const job of jobs) {
    try {
      if (job.existing) {
        const file = await snapshot(sheets, job.existing);
        console.log(`   ↳ backup ${job.existing.title}: ${path.relative(path.join(__dirname, '..'), file)}`);
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: { requests: [{ deleteSheet: { sheetId: job.existing.sheetId } }] }
        });
        invalidateMetaCache();
      }

      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{
            duplicateSheet: {
              sourceSheetId: source.sheetId,
              newSheetName: job.title
            }
          }]
        }
      });
      invalidateMetaCache();
      invalidateValuesCache(job.title);

      const updates = labelUpdates(job.title, sourceRows, weeklies, year, job.month);
      if (updates.length) {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: { valueInputOption: 'RAW', data: updates }
        });
      }
      try {
        const extraEditors = String(arg('editors', '') || '').split(',').map(s => s.trim()).filter(Boolean);
        await protectSheet(sheets, job.title, { extraEditors });
      } catch (e) {
        console.warn(`   ⚠️  ${job.title}: không đặt được vùng bảo vệ:`, e.message);
      }
      done++;
      console.log(`   ✓ ${job.title}`);
    } catch (e) {
      console.error(`   ❌ ${job.title}: ${e.message}`);
      process.exit(1);
    }
  }

  invalidateMetaCache();
  console.log(`\n✅ Đã tạo lại ${done} tab từ "${source.title}".`);
  console.log('   Kiểm tra: npm run month:check -- --sheet "THÁNG 1-2027" ...\n');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
