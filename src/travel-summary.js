// =====================================================
// TRAVEL-SUMMARY — thêm nhóm mới vào tab "TỔNG KẾT <tên>"
//
// Tab tổng kết du lịch có bảng THEO NHÓM riêng (mỗi nhóm 1 dòng
// SUMIF + dòng Tổng cộng) và dropdown Nhóm của KẾ HOẠCH CHI TIẾT.
// Khi app thêm nhóm mới ở tab DU LỊCH <tên> thì phải chèn thêm
// dòng nhóm vào đây, nới vùng Tổng cộng và nối option vào dropdown.
// =====================================================

const { foldVN, quoteTitle } = require('./sheet-templates');
const { normalizeCell } = require('./tables');
const { readListRule, addOptionToRule } = require('./column-rule');
const { setValidation } = require('./sheet-style');

const cell = (row, i) => (row && row[i] != null ? String(row[i]) : '');
const norm = v => foldVN(v);

/** Dịch số dòng trong công thức (A14 → A21), giữ vùng tuyệt đối $L$6:$L$35 */
function shiftFormulaRow(formula, fromRow, toRow) {
  const f = String(formula == null ? '' : formula);
  if (!f.startsWith('=') || !(fromRow > 0) || !(toRow > 0)) return f;
  const re = new RegExp(`(\\$?[A-Z]{1,3}\\$?)${fromRow}(?!\\d)`, 'g');
  return f.replace(re, (m, ref) => ref + toRow);
}

/** Quét tab tổng kết: bảng THEO NHÓM + khối KẾ HOẠCH CHI TIẾT */
function scanSummary(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const out = {
    catHeaderRow: 0, catFirstRow: 0, totalRow: 0, lastCatFormulaRow: 0,
    planHeaderRow: 0, planFirstRow: 0, planLastRow: 0, planCatCol: -1
  };
  const hi = list.findIndex(r => norm(cell(r, 0)) === 'nhom' && norm(cell(r, 1)) === 'du kien');
  if (hi >= 0) {
    out.catHeaderRow = hi + 1;
    out.catFirstRow = hi + 2;
    for (let i = hi + 1; i < list.length; i++) {
      const label = cell(list[i], 0).trim();
      if (norm(label).startsWith('tong cong')) { out.totalRow = i + 1; break; }
      if (label) out.lastCatFormulaRow = i + 1;
    }
  }
  let ti = -1;
  for (let i = 0; i < list.length && ti < 0; i++) {
    if ((list[i] || []).some(c => norm(c) === 'ke hoach chi tiet')) ti = i;
  }
  if (ti >= 0) {
    for (let i = ti + 1; i < list.length; i++) {
      const r = list[i] || [];
      const nhomIdx = r.findIndex(c => norm(c) === 'nhom');
      const hasDuKien = r.some(c => norm(c) === 'du kien');
      if (nhomIdx < 0 || !hasDuKien) continue;
      out.planHeaderRow = i + 1;
      out.planFirstRow = i + 2;
      out.planCatCol = nhomIdx;
      for (let j = i + 1; j < list.length; j++) {
        if ((list[j] || []).some(c => norm(c).startsWith('tong plan'))) {
          out.planLastRow = j;
          break;
        }
      }
      if (!out.planLastRow) out.planLastRow = out.planFirstRow + 23;
      break;
    }
  }
  return out;
}

/** Dòng chèn nằm trong vùng kế hoạch (layout cũ) → vùng plan dời xuống 1 dòng */
function expandPlanRange(formula, scan) {
  if (!(scan.planFirstRow && scan.planLastRow) || !(scan.totalRow <= scan.planLastRow)) {
    return formula;
  }
  const last = scan.planLastRow;
  const re = new RegExp(
    `(\\$[A-Z]{1,3}\\$?${scan.planFirstRow}:\\$?[A-Z]{1,3}\\$)${last}(?!\\d)`, 'g');
  return formula.replace(re, (m, ref) => ref + (last + 1));
}

/** Dòng ngay trên Tổng cộng còn trống (vd dòng nhóm rác đã xoá giá trị) → điền vào thay vì chèn dòng */
function findReusableRow(scan, rows) {
  if (!scan || !scan.catFirstRow || !scan.totalRow) return 0;
  const r = scan.totalRow - 1;
  if (r < scan.catFirstRow) return 0;
  const row = (rows || [])[r - 1] || [];
  for (let c = 0; c <= 4; c++) {
    if (String(row[c] == null ? '' : row[c]).trim() !== '') return 0;
  }
  return r;
}

/** Giá trị dòng nhóm mới (chèn ngay trước dòng Tổng cộng) */
function buildNewCategoryValues(scan, rows, name) {
  const newRow = scan.totalRow;
  const srcRow = scan.lastCatFormulaRow || scan.catFirstRow;
  const src = rows[srcRow - 1] || [];
  const copy = (col) => {
    const f = cell(src, col).trim();
    return f.startsWith('=') ? expandPlanRange(shiftFormulaRow(f, srcRow, newRow), scan) : '';
  };
  const b = copy(1);
  const c = copy(2);
  const d = copy(3) || (b && c ? `=B${newRow}-C${newRow}` : '');
  return { row: newRow, values: [name, b, c, d] };
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Đếm cả khoản có Nhóm lạ (không nằm trong bảng THEO NHÓM), không chỉ dòng trống */
function fixCheckFormula(f, scan, rows, newLast) {
  if (!f) return f;
  const cf = cell(rows[scan.catFirstRow - 1] || [], 2);
  const m = /SUMIF\(\s*('(?:[^']|'')+'|[^!;]+)!\$?([A-Z]{1,3}):\$?\2\s*;/.exec(cf);
  if (!m) return f;
  const sheetRef = m[1];
  const nhomCol = m[2];
  const money = new RegExp(`;\\s*${escapeRe(sheetRef)}!\\$?([A-Z]{1,3}):\\$?\\1\\s*\\)`).exec(cf);
  if (!money) return f;
  const moneyCol = money[1];
  const first = scan.catFirstRow;
  const count = `SUMPRODUCT((${sheetRef}!${moneyCol}2:${moneyCol}>0)*` +
    `(COUNTIF($A$${first}:$A$${newLast};${sheetRef}!${nhomCol}2:${nhomCol})=0))`;
  return f.replace(/COUNTIFS\([^)]*\)/, count);
}

/** Dòng Tổng cộng sau khi chèn thêm 1 dòng nhóm: nới vùng SUM, dịch dòng */
function extendTotalFormulas(scan, rows, newTotalRow) {
  const oldT = scan.totalRow;
  const oldLast = oldT - 1;
  const newLast = oldT;
  const first = scan.catFirstRow;
  const src = rows[oldT - 1] || [];
  const shift = f => shiftFormulaRow(f, oldT, newTotalRow);
  const extend = f => String(f)
    .replace(new RegExp(`B${first}:B${oldLast}(?!\\d)`, 'g'), `B${first}:B${newLast}`)
    .replace(new RegExp(`C${first}:C${oldLast}(?!\\d)`, 'g'), `C${first}:C${newLast}`);
  const b = src[1] ? extend(shift(src[1])) : `=SUM(B${first}:B${newLast})`;
  const c = src[2] ? shift(src[2]) : '';
  const d = src[3] ? shift(src[3]) : `=B${newTotalRow}-C${newTotalRow}`;
  const e = src[4] ? fixCheckFormula(extend(shift(src[4])), scan, rows, newLast) : '';
  return [cell(src, 0) || 'Tổng cộng', b, c, d, e];
}

/** Tìm tab "TỔNG KẾT <tên>" tương ứng với tab "DU LỊCH <tên>" */
function findSummaryMeta(meta, dataTitle) {
  const fd = foldVN(dataTitle);
  if (!fd.startsWith('du lich ')) return null;
  const suffix = foldVN(String(dataTitle).trim().slice(7));
  const want = ('tong ket ' + suffix).trim();
  return (meta || []).find(m => !m.hidden && foldVN(m.title) === want) || null;
}

/**
 * Đồng bộ 1 nhóm vào tab tổng kết (chèn dòng nếu chưa có + nối dropdown plan).
 * Idempotent: chạy lại không chèn trùng.
 */
async function syncTravelSummary(sheets, meta, spreadsheetId, dataTitle, category) {
  const sumMeta = findSummaryMeta(meta, dataTitle);
  if (!sumMeta) return null;
  const sumTitle = sumMeta.title;
  const q = quoteTitle(sumTitle);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${q}!A1:M200`,
    valueRenderOption: 'FORMULA'
  });
  const rows = res.data.values || [];
  const scan = scanSummary(rows);
  if (!scan.catHeaderRow || !scan.totalRow) return { title: sumTitle, updated: false };

  const labels = [];
  for (let r = scan.catHeaderRow + 1; r < scan.totalRow; r++) {
    const v = cell(rows[r - 1] || [], 0).trim();
    if (v) labels.push(v);
  }
  const exists = labels.some(l => normalizeCell(l) === normalizeCell(category));
  let updated = false;
  let inserted = false;

  if (!exists) {
    const reuseRow = findReusableRow(scan, rows);
    if (reuseRow) {
      const reuseScan = { ...scan, totalRow: reuseRow, planFirstRow: 0, planLastRow: 0 };
      const added = buildNewCategoryValues(reuseScan, rows, category);
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: [{ range: `${q}!A${reuseRow}:D${reuseRow}`, values: [added.values] }]
        }
      });
    } else {
      const added = buildNewCategoryValues(scan, rows, category);
      const newTotalRow = scan.totalRow + 1;
      const totalValues = extendTotalFormulas(scan, rows, newTotalRow);
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: [{
            insertDimension: {
              range: {
                sheetId: sumMeta.sheetId, dimension: 'ROWS',
                startIndex: scan.totalRow - 1, endIndex: scan.totalRow
              },
              inheritFromBefore: true
            }
          }]
        }
      });
      inserted = true;
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: [
            { range: `${q}!A${added.row}:D${added.row}`, values: [added.values] },
            { range: `${q}!A${newTotalRow}:E${newTotalRow}`, values: [totalValues] }
          ]
        }
      });
    }
    updated = true;
  }

  // Dropdown Nhóm của KẾ HOẠCH CHI TIẾT (layout cũ ở cột L, layout A:H ở cột E)
  if (scan.planCatCol >= 0) {
    const shifted = updated && inserted && scan.totalRow <= scan.planLastRow ? 1 : 0;
    const pFirst = scan.planFirstRow;
    const pLast = scan.planLastRow + shifted;
    const dv = await readListRule(sheets, spreadsheetId, sumTitle,
      scan.planCatCol, pFirst, pFirst);
    if (dv) {
      const built = addOptionToRule(dv, category);
      if (built.added) {
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [setValidation(sumMeta.sheetId, pFirst - 1, pLast,
              scan.planCatCol, scan.planCatCol + 1, built.rule)]
          }
        });
      }
    }
  }

  return { title: sumTitle, updated };
}

/**
 * Bù các nhóm đã có trong dropdown cột Nhóm của tab dữ liệu nhưng còn thiếu
 * trong bảng THEO NHÓM của tab tổng kết (vd nhóm thêm trước khi có đồng bộ).
 */
async function syncMissingCategories(sheets, meta, spreadsheetId, dataTitle, colIndex) {
  const dv = await readListRule(sheets, spreadsheetId, dataTitle, colIndex);
  const options = dv ? ((dv.condition && dv.condition.values) || [])
    .map(v => String((v && v.userEnteredValue) || '').trim()).filter(Boolean) : [];
  const added = [];
  let title = null;
  for (const name of options) {
    const r = await syncTravelSummary(sheets, meta, spreadsheetId, dataTitle, name);
    if (!r) continue;
    title = r.title;
    if (r.updated) added.push(name);
  }
  return { title, options, added };
}

/** Tìm các dòng nhóm trong bảng THEO NHÓM khớp tên cần bỏ (dòng 1-based) */
function findCategoryRows(scan, rows, names) {
  const want = new Set((names || [])
    .map(n => normalizeCell(String(n == null ? '' : n).trim()))
    .filter(Boolean));
  const out = [];
  if (!scan || !scan.catHeaderRow || !scan.totalRow) return out;
  for (let r = scan.catHeaderRow + 1; r < scan.totalRow; r++) {
    const label = cell((rows || [])[r - 1] || [], 0).trim();
    if (label && want.has(normalizeCell(label))) out.push({ row: r, name: label });
  }
  return out;
}

module.exports = {
  shiftFormulaRow, scanSummary, buildNewCategoryValues,
  extendTotalFormulas, findSummaryMeta, syncTravelSummary,
  syncMissingCategories, findCategoryRows, findReusableRow
};
