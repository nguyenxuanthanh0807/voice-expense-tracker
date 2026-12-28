#!/usr/bin/env node
// =====================================================
// REMOVE TRAVEL CATEGORIES — bỏ nhóm rác khỏi tab du lịch
//
// Bỏ tên nhóm khỏi dropdown cột "Nhóm" của tab DU LỊCH <tên> và dropdown
// Nhóm của KẾ HOẠCH CHI TIẾT (tab TỔNG KẾT), rồi xoá GIÁ TRỊ dòng nhóm
// tương ứng trong bảng THEO NHÓM (KHÔNG xoá dòng — giữ công thức tham chiếu).
// Mặc định từ chối tên nhóm còn được dùng trong dữ liệu / kế hoạch / còn tiền.
// Thêm --clear-rows để xoá GIÁ TRỊ các dòng dữ liệu đang gắn nhóm cần bỏ
// (các cột app ghi; khôi phục nền + checkbox/dropdown; không xoá dòng).
//
// Xem trước:
//   npm run remove:travel-categories -- --sheet "DU LỊCH ĐÀ LẠT" --names "Test,Abc"
// Thực hiện (nên backup tab TỔNG KẾT + DU LỊCH trước): thêm --yes
// =====================================================

require('dotenv').config();
const app = require('../server');
const { SPREADSHEET_ID } = require('../src/config');
const { foldVN, quoteTitle } = require('../src/sheet-templates');
const { normalizeCell, colLetter } = require('../src/tables');
const { readListRule, removeOptionsFromRule } = require('../src/column-rule');
const {
  scanSummary, findSummaryMeta, findCategoryRows
} = require('../src/travel-summary');
const { setValidation } = require('../src/sheet-style');
const { clearRowHighlight } = require('../src/format');
const {
  invalidateValuesCache, invalidateValidationCache
} = require('../src/sheets-client');

const APPLY = process.argv.includes('--yes');
const CLEAR_ROWS = process.argv.includes('--clear-rows');

function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1].replace(/^"|"$/g, '');
  }
  return fallback;
}

function toAmount(v) {
  const s = String(v == null ? '' : v).replace(/[^\d-]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

(async () => {
  const names = String(arg('names', '')).split(',')
    .map(s => s.trim()).filter(Boolean);
  if (names.length === 0) {
    console.error('❌ Thiếu --names "Test,Abc" (danh sách nhóm cần bỏ).');
    process.exit(1);
  }
  const sheets = app.getSheetsClient();
  const meta = await app.getSpreadsheetMeta(sheets, { fresh: true });
  const want = arg('sheet', null);
  const list = meta.filter(m => !m.hidden && foldVN(m.title).startsWith('du lich ')
    && (!want || normalizeCell(m.title) === normalizeCell(want)));
  if (list.length === 0) {
    console.error('❌ Không thấy tab "DU LỊCH <tên>"' + (want ? ` khớp "${want}"` : '') + '.');
    process.exit(1);
  }
  const wantSet = new Set(names.map(n => normalizeCell(n)));

  let changed = 0;
  for (const m of list) {
    const rows = await app.readAllValues(sheets, m.title, { fresh: true });
    const tables = app.detectTables(rows, m.tables || []);
    const table = tables.find(t => t.categoryCol >= 0);
    if (!table) {
      console.log(`\n- ${m.title}: không có cột "Nhóm"`);
      continue;
    }
    const sumMeta = findSummaryMeta(meta, m.title);
    const dataHits = [];
    rows.forEach((r, idx) => {
      const v = String((r || [])[table.categoryCol] || '').trim();
      if (v && wantSet.has(normalizeCell(v))) dataHits.push({ row: idx + 1, name: v });
    });
    const dataUsed = new Set(dataHits.map(h => normalizeCell(h.name)));
    const used = new Set();
    const ownedCols = [table.dateCol, table.noteCol, table.amountCol,
      table.payerCol, table.categoryCol]
      .filter((c, i, a) => Number.isInteger(c) && c >= 0 && a.indexOf(c) === i);

    const dvData = await readListRule(sheets, SPREADSHEET_ID, m.title, table.categoryCol);
    const dataRem = dvData ? removeOptionsFromRule(dvData, names) : { removed: [], rule: null };

    let sumRows = [];
    let scan = null;
    let catRows = [];
    let dvPlan = null;
    let planRem = { removed: [], rule: null };
    if (sumMeta) {
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: `${quoteTitle(sumMeta.title)}!A1:M200`,
        valueRenderOption: 'FORMATTED_VALUE'
      });
      sumRows = res.data.values || [];
      scan = scanSummary(sumRows);
      catRows = findCategoryRows(scan, sumRows, names);
      for (const cr of catRows) {
        const row = sumRows[cr.row - 1] || [];
        if (toAmount(row[1]) !== 0 || toAmount(row[2]) !== 0) used.add(normalizeCell(cr.name));
      }
      if (scan.planCatCol >= 0) {
        for (let r = scan.planFirstRow; r <= scan.planLastRow; r++) {
          const v = String(((sumRows[r - 1] || [])[scan.planCatCol]) || '').trim();
          if (v && wantSet.has(normalizeCell(v))) used.add(normalizeCell(v));
        }
        dvPlan = await readListRule(sheets, SPREADSHEET_ID, sumMeta.title,
          scan.planCatCol, scan.planFirstRow, scan.planFirstRow);
        if (dvPlan) planRem = removeOptionsFromRule(dvPlan, names);
      }
    }

    const blocked = names.filter(n =>
      used.has(normalizeCell(n)) || (!CLEAR_ROWS && dataUsed.has(normalizeCell(n))));
    const blockedSet = new Set(blocked.map(n => normalizeCell(n)));
    const allowed = names.filter(n => !blockedSet.has(normalizeCell(n)));
    const okSet = new Set(allowed.map(n => normalizeCell(n)));
    const okData = dataRem.removed.filter(n => okSet.has(normalizeCell(n)));
    const okPlan = planRem.removed.filter(n => okSet.has(normalizeCell(n)));
    const okRows = catRows.filter(cr => okSet.has(normalizeCell(cr.name)));
    const okClearRows = CLEAR_ROWS
      ? dataHits.filter(h => okSet.has(normalizeCell(h.name))) : [];

    console.log(`\n📋 ${m.title}${sumMeta ? ` → ${sumMeta.title}` : ''}`);
    console.log('   bỏ dropdown dữ liệu :', okData.join(', ') || '(không)');
    console.log('   bỏ dropdown kế hoạch:', okPlan.join(', ') || '(không)');
    console.log('   xoá giá trị dòng    :',
      okRows.map(cr => `${cr.row} (${cr.name})`).join(', ') || '(không)');
    if (CLEAR_ROWS) {
      console.log('   xoá giá trị dòng dữ liệu:',
        okClearRows.map(h => `${h.row} (${h.name})`).join(', ') || '(không)');
    }
    if (blocked.length) {
      console.log('   ⛔ còn dùng / còn tiền, không bỏ:', blocked.join(', '));
    }
    if (okData.length === 0 && okPlan.length === 0 && okRows.length === 0
      && okClearRows.length === 0) continue;
    changed++;
    if (!APPLY) continue;

    if (okClearRows.length) {
      const ranges = [];
      for (const h of okClearRows) {
        for (const c of ownedCols) {
          ranges.push(`${quoteTitle(m.title)}!${colLetter(c + 1)}${h.row}`);
        }
      }
      await sheets.spreadsheets.values.batchClear({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { ranges }
      });
      const restore = [];
      if (table.payerCol >= 0) {
        for (const h of okClearRows) {
          restore.push(setValidation(m.sheetId, h.row - 1, h.row,
            table.payerCol, table.payerCol + 1, {
              condition: { type: 'BOOLEAN' }, showCustomUi: true, strict: true
            }));
        }
      }
      if (restore.length) {
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: { requests: restore }
        });
      }
      for (const h of okClearRows) {
        try {
          await clearRowHighlight(sheets, m.title, m.sheetId, table, h.row - 1,
            m.protectedRanges || []);
        } catch (e) {
          console.warn(`Không khôi phục được nền dòng ${h.row}:`, e.message);
        }
      }
    }
    if ((okData.length || okClearRows.length) && dvData) {
      const built = removeOptionsFromRule(dvData, allowed);
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [setValidation(m.sheetId, 1, Number(m.rowCount) || 1000,
            table.categoryCol, table.categoryCol + 1, built.rule || dvData)]
        }
      });
      invalidateValidationCache(m.title, table.categoryCol);
    }
    if (okPlan.length && dvPlan && sumMeta && scan.planCatCol >= 0) {
      const built = removeOptionsFromRule(dvPlan, allowed);
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [setValidation(sumMeta.sheetId, scan.planFirstRow - 1,
            scan.planLastRow, scan.planCatCol, scan.planCatCol + 1, built.rule)]
        }
      });
    }
    if (okRows.length && sumMeta) {
      await sheets.spreadsheets.values.batchClear({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          ranges: okRows.map(cr => `${quoteTitle(sumMeta.title)}!A${cr.row}:E${cr.row}`)
        }
      });
      invalidateValuesCache(sumMeta.title);
    }
    invalidateValuesCache(m.title);
  }

  if (changed === 0) {
    console.log('\n✅ Không có gì để bỏ.');
  } else if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để ghi (nên backup tab trước).');
  } else {
    console.log('\n✅ Đã bỏ nhóm khỏi dropdown + xoá GIÁ TRỊ dòng nhóm (không xoá dòng).');
  }
})().catch(e => { console.error(e.message); process.exit(1); });
