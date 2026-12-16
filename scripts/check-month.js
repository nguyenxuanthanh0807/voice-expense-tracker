#!/usr/bin/env node
// =====================================================
// CHECK MONTH — kiểm tra tab tháng mới trước khi ghi (CHỈ ĐỌC)
//
// Dùng:
//   npm run month:check -- --sheet "THÁNG 1-2027"
//   npm run month:check -- --gid=123456
//
// Kiểm tra: đủ bảng, kiểu cột ngày/tiền, ô lỗi, còn dữ liệu tháng cũ,
// dòng trống sắp ghi có công thức Anh/Em không. KHÔNG ghi gì vào Sheet.
// =====================================================

require('dotenv').config();

const { getSheetsClient, getSpreadsheetMeta, readAllValues } = require('../src/sheets-client');
const {
  detectTables, buildRowValues, isTotalRowIn, normalizeCell, colLetter
} = require('../src/tables');
const { isReadOnlySheet } = require('../src/sheet-tabs');
const { parseMonthTab, monthOfDate, monthLabel } = require('../src/month-tab');
const {
  WEEK_TABLE_RE, ANH_TABLE_RE, INCOME_TABLE_RE, weekRanges
} = require('../src/week-labels');

function argValue(names) {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    for (const n of names) {
      if (a === '--' + n) return argv[i + 1] || '';
      if (a.startsWith('--' + n + '=')) return a.slice(n.length + 3);
    }
  }
  return '';
}

const fold = s => String(s == null ? '' : s).toLowerCase().trim();
const ERR_RE = /^#(REF!|NAME\?|VALUE!|DIV\/0!|N\/A)/;

function quoteTitle(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const wantedTitle = argValue(['sheet', 'tab']);
  const wantedGid = Number(argValue(['gid'])) || 0;
  const pinnedGid = Number(process.env.SHEET_GID) || 0;

  const sh = wantedGid
    ? meta.find(m => m.sheetId === wantedGid)
    : wantedTitle
      ? meta.find(m => fold(m.title) === fold(wantedTitle))
      : meta.find(m => m.sheetId === pinnedGid);

  if (!sh) {
    console.error(`\n❌ Không tìm thấy tab "${wantedTitle || wantedGid || pinnedGid}".`);
    console.error('   Các tab hiện có:');
    meta.forEach(m => console.error(`   - ${m.title} (gid ${m.sheetId})`));
    process.exit(1);
  }

  if (isReadOnlySheet(sh.title)) {
    console.error(`\n❌ Tab "${sh.title}" là tab chỉ đọc — không dùng để ghi chi tiêu.`);
    process.exit(1);
  }

  const rows = await readAllValues(sheets, sh.title, { fresh: true });
  const tables = detectTables(rows, sh.tables || []);
  const errors = [];
  const warnings = [];

  console.log(`\n================ ${sh.title} (gid ${sh.sheetId}) ================`);
  console.log(`Bảng nhận diện: ${tables.length} / Table trong Sheet: ${(sh.tables || []).length}`);

  if (tables.length === 0) {
    errors.push('Không nhận ra bảng nào. Kiểm tra tên cột/kiểu bảng.');
  }

  const byName = re => tables.find(t => re.test(normalizeCell(t.label + ' ' + t.key)));
  const weekly = tables.filter(t => WEEK_TABLE_RE.test(normalizeCell(t.label + ' ' + t.key)));
  const income = tables.find(t => t.kind === 'income') || byName(INCOME_TABLE_RE);
  const anh = byName(ANH_TABLE_RE);
  const tabMonth = parseMonthTab(sh.title);
  const expectedWeeks = tabMonth && tabMonth.year
    ? weekRanges(tabMonth.year, tabMonth.month).length
    : 5;

  if (!income) errors.push('Thiếu bảng thu nhập (TỔNG THU CHẠY SHIP).');
  if (weekly.length < 4) {
    errors.push(`Cần ít nhất 4 bảng TỔNG CHI TUẦN, hiện có ${weekly.length}.`);
  } else if (weekly.length < expectedWeeks) {
    warnings.push(`Có ${weekly.length} bảng tuần — tháng này cần đủ ${expectedWeeks} ` +
      `(TUẦN 01..${String(expectedWeeks).padStart(2, '0')}). Chạy add-week-table.`);
  } else if (weekly.length > expectedWeeks) {
    warnings.push(`Có ${weekly.length} bảng tuần — nhiều hơn ${expectedWeeks} bảng của tháng này.`);
  }
  if (!anh) warnings.push('Không thấy bảng TIỀN CHI CỦA ANH (nếu không dùng thì bỏ qua).');

  for (const t of tables) {
    console.log(`\n▶ ${t.label}`);
    console.log(`   header dòng ${t.headerRow + 1} | dòng cuối ${t.lastDataRow + 1}`);
    console.log(`   cột: ${t.columnNames.slice(0, 8).join(' | ')}`);

    const hasAmount = t.amountCol >= 0 || t.hasAnhCol || t.hasEmCol || t.kind === 'income';
    if (!hasAmount) {
      warnings.push(`${t.label}: không tìm thấy cột tiền.`);
    } else if (t.amountCol >= 0 && t.amountColType === 'TEXT') {
      warnings.push(`${t.label}: cột tiền đang TEXT — số tiền sẽ không cộng được.`);
    }
    if (t.dateColType && !['DATE', 'DATE_TIME', 'TEXT'].includes(t.dateColType)) {
      warnings.push(`${t.label}: cột ngày kiểu ${t.dateColType} (nên là DATE/DATE_TIME/TEXT).`);
    }
  }

  // Ô lỗi / công thức hỏng
  let formulaRows = [];
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: process.env.SPREADSHEET_ID,
      range: `${quoteTitle(sh.title)}!A1:J${Math.max(rows.length, 1)}`,
      valueRenderOption: 'FORMULA'
    });
    formulaRows = res.data.values || [];
    formulaRows.forEach((row, r) => {
      (row || []).forEach((v, c) => {
        if (typeof v === 'string' && ERR_RE.test(v.trim())) {
          errors.push(`Ô ${colLetter(c + 1)}${r + 1} lỗi ${v.trim()}`);
        }
      });
    });
  } catch (e) {
    warnings.push('Không đọc được công thức: ' + e.message);
  }

  // Còn dữ liệu tháng cũ?
  if (tabMonth) {
    let stale = 0;
    const samples = [];
    for (const t of tables) {
      // Bảng thu nhập được phép có dòng của tuần trước (vd 21-22/11) — bỏ qua.
      if (t.kind === 'income') continue;
      const dc = t.dateCol || 0;
      for (let i = t.headerRow + 1; i <= t.lastDataRow; i++) {
        const row = rows[i] || [];
        if (isTotalRowIn(row, t)) continue;
        const p = monthOfDate(row[dc]);
        if (!p) continue;
        const sameMonth = p.month === tabMonth.month;
        const sameYear = tabMonth.year == null || p.year == null || p.year === tabMonth.year;
        if (sameMonth && sameYear) continue;
        stale++;
        if (samples.length < 3) samples.push(`${colLetter(dc + 1)}${i + 1}=${String(row[dc])}`);
      }
    }
    if (stale > 0) {
      warnings.push(`Còn ${stale} dòng ngày không thuộc ${monthLabel(tabMonth)} ` +
        `(vd ${samples.join(', ')}). Chỉ xoá GIÁ TRỊ, giữ dòng/công thức.`);
    }
    console.log(`\nTháng của tab: ${monthLabel(tabMonth)} · dòng tháng cũ: ${stale}`);
  } else {
    console.log('\nTên tab không theo quy ước "THÁNG M-YYYY" → bỏ qua kiểm tra tháng cũ.');
  }

  // Dòng sắp ghi có công thức Anh/Em?
  for (const t of weekly) {
    const cols = [t.dateCol || 0, t.amountCol, t.noteCol].filter(c => c >= 0);
    const last = Math.min(t.endRow - 1, rows.length - 1);
    let free = -1;
    for (let i = t.headerRow + 1; i <= last; i++) {
      const row = rows[i] || [];
      if (isTotalRowIn(row, t)) break;
      if (cols.every(c => String(row[c] == null ? '' : row[c]).trim() === '')) {
        free = i;
        break;
      }
    }
    if (free < 0) {
      console.log(`   ${t.label}: không còn dòng trống — app sẽ chèn dòng mới (bình thường).`);
      continue;
    }
    const frow = formulaRows[free] || [];
    const formulaCols = [t.emCol, t.anhCol, t.payerCol].filter(c => c >= 0);
    const hasFormula = formulaCols.some(c =>
      typeof frow[c] === 'string' && frow[c].trim().startsWith('='));
    if (!hasFormula) {
      warnings.push(`${t.label}: dòng trống ${free + 1} chưa có công thức Anh/Em — ` +
        'kiểm tra lại bản copy trước khi ghi.');
    }
    console.log(`Sẽ ghi vào ${t.label} dòng ${free + 1}: ` +
      JSON.stringify(buildRowValues(t, { date: '', amount: 50000, note: '(kiểm tra)' })));
  }

  if (warnings.length > 0) {
    console.log('\n⚠️  Cảnh báo:');
    warnings.forEach(w => console.log('   - ' + w));
  }
  if (errors.length > 0) {
    console.log('\n❌ Lỗi:');
    errors.forEach(e => console.log('   - ' + e));
  }
  console.log(`\n${errors.length === 0 ? '✅ Tab sẵn sàng để ghi (nếu không còn cảnh báo quan trọng).'
    : '❌ Cần sửa các lỗi trên trước khi ghi.'}`);
  console.log('KHÔNG có dữ liệu nào bị ghi vào Sheet.\n');
  process.exitCode = errors.length > 0 ? 1 : 0;
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
