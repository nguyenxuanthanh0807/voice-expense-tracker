#!/usr/bin/env node
// =====================================================
// E2E CÔNG THỨC (chạy trên tab TEST)
//
// Kiểm tra khi thêm record: công thức không mất, không phát sinh ô lỗi,
// tổng tăng đúng số tiền, dòng mới hiện ngày + giờ, hoàn tác trả về như cũ.
//
// Chạy:  npm run e2e:formulas -- --yes
// =====================================================

const L = require('./e2e-lib');
const { weekOf } = require('../src/table-options');
const { weekRanges, parseYearMonth, MAX_WEEK, ANH_TABLE_RE } = require('../src/week-labels');
const { monthKeyOfTitle } = require('../src/month-tab');

const NOTE = L.TEST_MARKER + ' cong thuc';
const AMOUNT = 33333;
const ERR_RE = /^#(REF|VALUE|DIV\/0|NAME|N\/A|NUM|NULL)/;

(async () => {
  L.requireYes();
  const GID = L.targetGid();
  const app = require('../server');
  const sheets = app.getSheetsClient();
  const SID = process.env.SPREADSHEET_ID;

  const meta = await app.getSpreadsheetMeta(sheets, { fresh: true });
  const sheet = meta.find(m => m.sheetId === GID);
  if (!sheet) throw new Error('Không tìm thấy tab gid ' + GID);
  const TITLE = sheet.title;
  console.log('Tab test:', TITLE, `(${GID})`);

  // Ngày test + bảng tuần lấy theo đúng tháng của tab
  const monthKey = monthKeyOfTitle(TITLE);
  const ym = monthKey ? parseYearMonth(monthKey) : null;
  const ranges = ym ? weekRanges(ym.year, ym.month, MAX_WEEK) : [];
  const targetRange = ranges.find(r => r.week === 2) || ranges[0] || null;
  const targetWeek = targetRange ? targetRange.week : 0;
  const ENTRY_DATE = targetRange ? `${targetRange.fromDay}/${ym.month}/${ym.year}` : '7/12/2026';

  const rows0 = await app.readAllValues(sheets, TITLE, { fresh: true });
  const tables0 = app.detectTables(rows0, sheet.tables || []);
  const weekTable = tables0.find(t => weekOf(t) === targetWeek) ||
    tables0.filter(t => weekOf(t) > 0).sort((a, b) => weekOf(b) - weekOf(a))[0];
  const anhTable = tables0.find(t =>
    ANH_TABLE_RE.test(app.normalizeCell(`${t.key || ''} ${t.label || ''}`)));
  if (!weekTable || !anhTable) throw new Error('Không tìm thấy bảng tuần/TIỀN CHI CỦA ANH');
  const TABLES = [weekTable.key, anhTable.key];

  const { base, close } = await L.startServer();
  const cookie = L.sessionCookie();

  const values = async (range, render) => {
    const p = { spreadsheetId: SID, range: `'${TITLE}'!${range}` };
    if (render) p.valueRenderOption = render;
    return (await sheets.spreadsheets.values.get(p)).data.values || [];
  };

  /**
   * Chụp trạng thái công thức + tổng của 1 bảng.
   * `endRow` cố định lấy TRƯỚC khi ghi: sau khi ghi, lastDataRow tăng làm range
   * tự mở rộng và đếm thêm công thức của dòng kế tiếp (false positive).
   */
  async function snapshot(table, endRow) {
    const c1 = app.colLetter(table.startCol + 1);
    const c2 = app.colLetter(table.startCol + table.columnNames.length);
    const r1 = table.headerRow + 1;
    const r2 = endRow || table.endRow || (table.lastDataRow + 3);
    const range = `${c1}${r1}:${c2}${r2}`;

    const formulaRows = await values(range, 'FORMULA');
    const fmtRows = await values(range);
    const rawRows = await values(range, 'UNFORMATTED_VALUE');

    let formCount = 0;
    const errs = [];
    formulaRows.forEach((row, i) => (row || []).forEach((c, j) => {
      const s = String(c == null ? '' : c);
      if (s.startsWith('=')) formCount++;
      if (ERR_RE.test(s)) errs.push(`${app.colLetter(table.startCol + j + 1)}${r1 + i}=${s}`);
    }));

    const amtCol = table.amountCol >= 0 ? table.amountCol : (table.hasAnhCol ? table.anhCol : table.emCol);
    let dataSum = 0;
    let dataRows = 0;
    fmtRows.forEach((row, i) => {
      const dateStr = String(row[table.dateCol] == null ? '' : row[table.dateCol]);
      if (!app.isDateCell(dateStr)) return;
      dataRows++;
      const v = Number(String((rawRows[i] || [])[amtCol] ?? '').replace(/[^0-9.-]/g, ''));
      if (Number.isFinite(v)) dataSum += v;
    });

    return { formCount, errs, dataSum, dataRows };
  }

  const findTable = async (key) => {
    const fresh = await app.getSpreadsheetMeta(sheets, { fresh: true });
    const rows = await app.readAllValues(sheets, TITLE, { fresh: true });
    const tables = app.detectTables(rows, (fresh.find(m => m.sheetId === GID) || {}).tables || []);
    return tables.find(t => t.key === key);
  };

  const logBefore = await L.logRowCount();
  const tokens = [];

  try {
    for (const key of TABLES) {
      console.log(`\n--- ${key} ---`);
      const table = await findTable(key);
      if (!table) { L.check(`${key}: tìm thấy bảng`, false); continue; }

      const beforeEnd = table.endRow;
      const before = await snapshot(table, beforeEnd);
      L.check(`${key}: trước khi ghi có công thức`, before.formCount > 0,
        `${before.formCount} công thức, tổng ${before.dataSum}`);

      const res = await L.api(base, cookie, 'POST', '/api/submit-expense', {
        sheetId: GID, tableKey: key, date: ENTRY_DATE, note: NOTE, amount: AMOUNT
      });
      const row = res.json?.insertedRow;
      if (res.json?.undoToken) tokens.push(res.json.undoToken);
      L.check(`${key}: ghi record thành công`, res.status === 200 && !!row,
        `row ${row} mode ${res.json?.mode} ${res.json?.error || ''}`);

      if (!row) continue;

      const after = await snapshot(await findTable(key), beforeEnd);
      L.check(`${key}: KHÔNG mất công thức`, after.formCount >= before.formCount,
        `${before.formCount} → ${after.formCount}`);
      L.check(`${key}: KHÔNG có ô lỗi công thức`, after.errs.length === 0,
        after.errs.slice(0, 3).join(', ') || 'không có');
      L.check(`${key}: tổng dữ liệu tăng đúng ${AMOUNT}`, after.dataSum === before.dataSum + AMOUNT,
        `${before.dataSum} → ${after.dataSum}`);
      L.check(`${key}: số dòng dữ liệu +1`, after.dataRows === before.dataRows + 1,
        `${before.dataRows} → ${after.dataRows}`);

      if (table.dateColType !== 'TEXT') {
        const dc = app.colLetter((table.dateCol || 0) + 1);
        const g = await sheets.spreadsheets.get({
          spreadsheetId: SID,
          ranges: [`'${TITLE}'!${dc}${row}`],
          includeGridData: true,
          fields: 'sheets(data(rowData(values(effectiveFormat(numberFormat)))))'
        });
        const cell = (((g.data.sheets || [])[0] || {}).data?.[0]?.rowData?.[0]?.values || [])[0] || {};
        const pat = cell.effectiveFormat?.numberFormat?.pattern || '';
        L.check(`${key}: dòng mới hiện ngày + giờ`, /h{1,2}:mm/i.test(pat), pat || '(không có)');
      }

      if (res.json?.undoToken) {
        const u = await L.api(base, cookie, 'POST', '/api/undo', { token: res.json.undoToken });
        L.check(`${key}: hoàn tác thành công`, u.status === 200 && u.json?.success === true);
        tokens.pop();

        const back = await snapshot(await findTable(key), beforeEnd);
        L.check(`${key}: hoàn tác trả tổng về như cũ`, back.dataSum === before.dataSum,
          `${back.dataSum} (trước: ${before.dataSum})`);
        L.check(`${key}: hoàn tác giữ nguyên công thức`, back.formCount === before.formCount,
          `${back.formCount} (trước: ${before.formCount})`);
        L.check(`${key}: hoàn tác không tạo ô lỗi`, back.errs.length === 0);
      }
    }
  } finally {
    for (const token of tokens.reverse()) {
      try { await L.api(base, cookie, 'POST', '/api/undo', { token }); } catch (e) {}
    }
    const leftover = await L.clearTestRows(GID, TITLE, L.TEST_MARKER);
    const logCleaned = await L.cleanupLog(logBefore, L.TEST_MARKER, TITLE);
    L.check('dọn dữ liệu test', true, `xoá giá trị ${leftover} ô, ${logCleaned} dòng nhật ký`);
    await close();
  }

  process.exit(L.summary('E2E CÔNG THỨC') ? 1 : 0);
})().catch(e => { console.error('\n❌ Lỗi:', e.message, '\n'); process.exit(2); });
