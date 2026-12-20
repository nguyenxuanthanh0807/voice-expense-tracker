// =====================================================
// PROTECT-PLAN — tính vùng bảo vệ cần đặt cho 1 tab (hàm thuần, CHỈ ĐỌC)
// Chỉ bảo vệ: dòng tiêu đề, cột công thức (ô bắt đầu '='), dòng TỔNG.
// KHÔNG bảo vệ cột app ghi (ngày, nội dung, tiền chi, ai chi).
// =====================================================
'use strict';

function cellText(row, i) {
  return String((row && row[i] == null ? '' : row[i])).trim();
}

function isTotalFormula(v) {
  const s = String(v || '').trim();
  return s.startsWith('=SUM(') || /\[#TOTALS\]/i.test(s) || /\[\[#TOTALS\]/i.test(s);
}

/**
 * @param {object} opts { sheetId, tables, formulaRows }
 * @returns {Array<{sheetId:number, startRowIndex:number, endRowIndex:number,
 *   startColumnIndex:number, endColumnIndex:number, description:string}>}
 */
function buildProtectionPlan({ sheetId, tables, formulaRows }) {
  const out = [];
  const seen = new Set();
  const add = (r0, r1, c0, c1, description) => {
    if (!(r1 > r0) || !(c1 > c0)) return;
    const key = [sheetId, r0, r1, c0, c1].join(':');
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      sheetId, startRowIndex: r0, endRowIndex: r1,
      startColumnIndex: c0, endColumnIndex: c1, description
    });
  };
  const rows = Array.isArray(formulaRows) ? formulaRows : [];

  for (const t of (Array.isArray(tables) ? tables : [])) {
    if (!t) continue;
    const startCol = t.startCol || 0;
    const colCount = (t.columnNames || []).length;
    if (!colCount) continue;
    const endCol = startCol + colCount;
    const header = t.headerRow || 0;
    const label = t.label || t.key || ('bảng ' + (header + 1));

    // Dòng tiêu đề
    add(header, header + 1, startCol, endCol, `VET-AUTO: ${label} — tiêu đề`);

    const dataStart = header + 1;
    const dataEnd = Math.min(t.lastDataRow == null ? rows.length - 1 : t.lastDataRow,
      rows.length - 1);
    if (dataEnd >= dataStart) {
      // Cột có công thức
      for (let c = 0; c < colCount; c++) {
        let hasFormula = false;
        for (let r = dataStart; r <= dataEnd; r++) {
          if (cellText(rows[r], startCol + c).startsWith('=')) { hasFormula = true; break; }
        }
        if (hasFormula) {
          add(dataStart, dataEnd + 1, startCol + c, startCol + c + 1,
            `VET-AUTO: ${label} — cột công thức ${t.columnNames[c] || (c + 1)}`);
        }
      }
    }

    // Dòng tổng (có SUM / structured totals) nằm dưới dữ liệu
    const endRow = Math.min(t.endRow || (dataEnd + 2), rows.length);
    for (let r = dataEnd + 1; r < endRow; r++) {
      let total = false;
      for (let c = 0; c < colCount; c++) {
        if (isTotalFormula(cellText(rows[r], startCol + c))) { total = true; break; }
      }
      if (total) {
        add(r, r + 1, startCol, endCol, `VET-AUTO: ${label} — dòng tổng`);
        break;
      }
    }
  }
  return out;
}

/**
 * Tab không có Bảng (vd TỔNG KẾT du lịch): bảo vệ mọi ô công thức.
 * Gộp các ô công thức liền nhau trên cùng 1 dòng thành 1 vùng.
 */
function buildFormulaProtectionPlan({ sheetId, formulaRows }) {
  const out = [];
  const rows = Array.isArray(formulaRows) ? formulaRows : [];
  rows.forEach((row, r) => {
    const cells = Array.isArray(row) ? row : [];
    let start = -1;
    for (let c = 0; c <= cells.length; c++) {
      const isFormula = c < cells.length && String(cells[c] == null ? '' : cells[c]).trim().startsWith('=');
      if (isFormula && start < 0) start = c;
      if (!isFormula && start >= 0) {
        out.push({
          sheetId, startRowIndex: r, endRowIndex: r + 1,
          startColumnIndex: start, endColumnIndex: c,
          description: `VET-AUTO: công thức dòng ${r + 1}`
        });
        start = -1;
      }
    }
  });
  return out;
}

/** Hai vùng có giao nhau không (cùng sheet) */
function rangesOverlap(a, b) {
  if (!a || !b) return false;
  if (a.sheetId != null && b.sheetId != null && a.sheetId !== b.sheetId) return false;
  return a.startRowIndex < b.endRowIndex && b.startRowIndex < a.endRowIndex &&
    a.startColumnIndex < b.endColumnIndex && b.startColumnIndex < a.endColumnIndex;
}

module.exports = {
  buildProtectionPlan, buildFormulaProtectionPlan, rangesOverlap, isTotalFormula
};
