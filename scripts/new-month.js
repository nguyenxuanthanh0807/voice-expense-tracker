#!/usr/bin/env node
// =====================================================
// NEW MONTH — tạo tab tháng mới từ tab tháng trước
//
// Duplicate tab rồi XOÁ GIÁ TRỊ các cột app ghi (ngày/tiền/nội dung/ai chi/
// nhóm/tiền ứng/phê duyệt). Giữ nguyên công thức, định dạng, Table, dòng tổng.
//
// Xem trước:  npm run new-month -- --from "THÁNG 12" --to "THÁNG 1-2027"
// Thực hiện:  npm run new-month -- --from "THÁNG 12" --to "THÁNG 1-2027" --yes
//
// Staging (tên có tiền tố "Bản sao của"): thêm --any-name
// =====================================================

require('dotenv').config();

const { SPREADSHEET_ID } = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues,
  invalidateMetaCache, invalidateValuesCache
} = require('../src/sheets-client');
const { detectTables, colLetter, normalizeCell } = require('../src/tables');
const { parseMonthTab } = require('../src/month-tab');
const { protectSheet } = require('../src/protect-apply');
const {
  weekLabelsForMonth, weekSectionLabel, findWeekSectionRow, weekRanges, MAX_WEEK,
  WEEK_TABLE_RE, ANH_TABLE_RE
} = require('../src/week-labels');

const APPLY = process.argv.includes('--yes');
const ANY_NAME = process.argv.includes('--any-name');
const INVALID_TITLE_RE = /[\[\]*?\/\\:']/;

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

function cellRange(title, col0, r1, r2) {
  const c = colLetter(col0 + 1);
  return `${quoteTitle(title)}!${c}${r1 + 1}:${c}${r2 + 1}`;
}

/** 4 bảng TỔNG CHI TUẦN, xếp theo dòng header */
function weeklyTables(tables) {
  return tables.filter(t => t.kind === 'expense' &&
    WEEK_TABLE_RE.test(normalizeCell(t.label + ' ' + t.key)) &&
    !ANH_TABLE_RE.test(normalizeCell(t.label + ' ' + t.key)))
    .sort((a, b) => a.headerRow - b.headerRow);
}

/** Data cập nhật nhãn cả 5 bảng tuần theo tháng/năm */
function weekLabelData(title, tables, year, month, sourceRows) {
  const list = weeklyTables(tables);
  if (list.length < 4) return [];
  const maxWeeks = Math.min(list.length, MAX_WEEK);
  const labels = weekLabelsForMonth(year, month, maxWeeks);
  const data = [];
  for (let i = 0; i < maxWeeks; i++) {
    const t = list[i];
    const col = t.dateCol || 0;
    data.push({
      range: `${quoteTitle(title)}!${colLetter(col + 1)}${t.headerRow + 1}`,
      values: [[labels[i]]]
    });
    // Dòng tiêu đề tuần merged (nếu có)
    const sectionRow = findWeekSectionRow(sourceRows, t.headerRow);
    if (sectionRow >= 0) {
      data.push({
        range: `${quoteTitle(title)}!A${sectionRow + 1}`,
        values: [[weekSectionLabel(labels[i])]]
      });
    }
  }
  return data;
}

/** Cột app ghi (không phải công thức) cần xoá giá trị */
function columnsToClear(t) {
  const names = (t.columnNames || []).map(normalizeCell);
  const cols = new Set();
  const add = c => { if (Number.isInteger(c) && c >= 0 && c < names.length) cols.add(c); };

  add(t.dateCol);
  add(t.noteCol);
  add(t.amountCol);
  add(t.payerCol);
  add(t.categoryCol);
  if (t.kind === 'income') add(1);                                  // thu nhập thực tế
  if (t.amountCol < 0) {                                            // bảng chỉ có 1 cột chi
    if (t.hasAnhCol) add(t.anhCol);
    if (t.hasEmCol) add(t.emCol);
  }
  for (const kw of ['tiền ứng', 'đã phê duyệt', 'trạng thái']) {
    const i = names.findIndex(n => n.includes(kw));
    if (i >= 0) add(i);
  }
  return [...cols];
}

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });

  const fromTitle = arg('from', '');
  const toTitle = String(arg('to', '') || '').trim();
  const pinnedGid = Number(process.env.SHEET_GID) || 0;
  const source = fromTitle
    ? meta.find(m => normalizeCell(m.title) === normalizeCell(fromTitle))
    : meta.find(m => m.sheetId === pinnedGid);

  if (!source) {
    console.error(`\n❌ Không tìm thấy tab nguồn "${fromTitle || pinnedGid}".`);
    process.exit(1);
  }
  if (!toTitle) {
    console.error('\n❌ Thiếu --to. Ví dụ: --from "THÁNG 12" --to "THÁNG 1-2027"');
    process.exit(1);
  }
  if (INVALID_TITLE_RE.test(toTitle) || toTitle.length > 100) {
    console.error('\n❌ Tên tab đích không hợp lệ (không dùng [ ] * ? / \\ : \' hoặc quá 100 ký tự).');
    process.exit(1);
  }
  if (!ANY_NAME && !parseMonthTab(toTitle)) {
    console.error('\n❌ Tên tab đích phải dạng "THÁNG M-YYYY" (hoặc thêm --any-name để test).');
    process.exit(1);
  }
  if (normalizeCell(toTitle) === normalizeCell(source.title)) {
    console.error('\n❌ Tab đích trùng tab nguồn.');
    process.exit(1);
  }
  if (meta.some(m => normalizeCell(m.title) === normalizeCell(toTitle))) {
    console.error(`\n❌ Tab "${toTitle}" đã tồn tại.`);
    process.exit(1);
  }

  const rows = await readAllValues(sheets, source.title, { fresh: true });
  const tables = detectTables(rows, source.tables || []);
  if (tables.length === 0) {
    console.error(`\n❌ Không nhận ra bảng nào trong "${source.title}".`);
    process.exit(1);
  }

  const formulaRes = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${quoteTitle(source.title)}!A1:AZ${Math.max(rows.length, 1)}`,
    valueRenderOption: 'FORMULA'
  });
  const formulaRows = formulaRes.data.values || [];

  const plan = [];
  for (const t of tables) {
    const first = t.headerRow + 1;
    const last = t.lastDataRow;
    if (last < first) continue;

    const formulaCols = new Set();
    for (let c = 0; c < (t.columnNames || []).length; c++) {
      for (let r = first; r <= last; r++) {
        const v = (formulaRows[r] || [])[t.startCol + c];
        if (typeof v === 'string' && v.startsWith('=')) { formulaCols.add(c); break; }
      }
    }

    for (const c of columnsToClear(t)) {
      if (formulaCols.has(c)) continue;          // không bao giờ xoá công thức
      let hasValue = false;
      for (let r = first; r <= last; r++) {
        const v = (rows[r] || [])[t.startCol + c];
        if (String(v == null ? '' : v).trim() !== '') { hasValue = true; break; }
      }
      if (!hasValue) continue;
      plan.push({
        table: t.label,
        column: t.columnNames[c] || colLetter(t.startCol + c + 1),
        range: cellRange(toTitle, t.startCol + c, first, last),
        rows: last - first + 1
      });
    }
  }

  const targetMonth = parseMonthTab(toTitle);
  const labelData = targetMonth && targetMonth.year
    ? weekLabelData(toTitle, tables, targetMonth.year, targetMonth.month, rows)
    : [];
  const needWeeks = targetMonth && targetMonth.year
    ? weekRanges(targetMonth.year, targetMonth.month).length
    : 0;
  const haveWeeks = weeklyTables(tables).length;
  const missingWeeks = Math.max(0, needWeeks - haveWeeks);

  console.log(`\nNguồn : ${source.title} (gid ${source.sheetId})`);
  console.log(`Đích  : ${toTitle}`);
  console.log(`Bảng  : ${tables.length} · cột cần xoá giá trị: ${plan.length}`);
  plan.slice(0, 12).forEach(p =>
    console.log(`   - ${p.table} · ${p.column}: ${p.rows} dòng`));
  if (plan.length > 12) console.log(`   … và ${plan.length - 12} cột nữa`);
  if (labelData.length) {
    console.log('   Nhãn tuần: ' + labelData.map(d => d.values[0][0]).join(' · '));
  } else {
    console.log('   Nhãn tuần: bỏ qua (tên tab không có năm) — dùng fix:week-labels.');
  }
  if (missingWeeks > 0) {
    console.log(`   ⚠️  Tháng ${targetMonth.month}/${targetMonth.year} cần ${needWeeks} bảng tuần, ` +
      `nguồn chỉ có ${haveWeeks}.`);
    console.log(`      Sau khi tạo, thêm bảng tuần: npm run add-week-table -- --sheet "${toTitle}" ` +
      `--week ${haveWeeks + 1} --month ${targetMonth.year}-` +
      `${String(targetMonth.month).padStart(2, '0')} --yes`);
  }

  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để tạo tab mới và xoá các giá trị trên.');
    console.log('KHÔNG có dữ liệu nào bị ghi.\n');
    return;
  }

  let newId = null;
  try {
    const dup = await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [{
          duplicateSheet: {
            sourceSheetId: source.sheetId,
            insertSheetIndex: (source.index || 0) + 1,
            newSheetName: toTitle
          }
        }]
      }
    });
    newId = dup.data.replies?.[0]?.duplicateSheet?.properties?.sheetId || null;

    if (plan.length > 0) {
      await sheets.spreadsheets.values.batchClear({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { ranges: plan.map(p => p.range) }
      });
    }

    // Cập nhật nhãn TUẦN 02..04 theo tháng mới (lỗi ở đây không xoá tab).
    if (labelData.length) {
      try {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: { valueInputOption: 'RAW', data: labelData }
        });
      } catch (e) {
        console.warn('   ⚠️  Không cập nhật được nhãn tuần:', e.message);
      }
    }
  } catch (e) {
    if (newId != null) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { requests: [{ deleteSheet: { sheetId: newId } }] }
      }).catch(() => {});
    }
    console.error('\n❌ Tạo tab tháng thất bại:', e.message);
    console.error('   Đã cố xoá tab vừa tạo (nếu có). Tab nguồn không bị đổi.\n');
    process.exit(1);
  }

  invalidateMetaCache();
  invalidateValuesCache(toTitle);

  let protectInfo = null;
  if (!process.argv.includes('--no-protect')) {
    try {
      const extraEditors = String(arg('editors', '') || '').split(',').map(s => s.trim()).filter(Boolean);
      protectInfo = await protectSheet(sheets, toTitle, { extraEditors });
    } catch (e) {
      console.warn('   ⚠️  Không đặt được vùng bảo vệ:', e.message);
    }
  }

  console.log(`\n✅ Đã tạo tab "${toTitle}" (gid ${newId}) và xoá ${plan.length} cột giá trị.`);
  console.log('   Công thức / Table / dòng tổng / định dạng giữ nguyên.');
  if (protectInfo) console.log(`   Đã đặt ${protectInfo.added} vùng bảo vệ (Protect ranges).`);
  else if (!process.argv.includes('--no-protect')) {
    console.log(`   ⚠️  Chưa đặt vùng bảo vệ — chạy: npm run protect:ranges -- --sheet "${toTitle}" --yes`);
  }
  console.log('   Nhớ kiểm tra: npm run month:check -- --sheet "' + toTitle + '"\n');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
