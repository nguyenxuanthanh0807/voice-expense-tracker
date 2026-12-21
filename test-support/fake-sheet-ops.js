// =====================================================
// FAKE-SHEET-OPS — thao tác batchUpdate phụ cho Sheets giả
// Tách khỏi fake-sheets.js để file chính không vượt trần dòng.
// =====================================================
'use strict';

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function cloneMap(m) {
  return m ? new Map(Array.from(m.entries()).map(([k, v]) => [k, clone(v)])) : new Map();
}

function applyUpdateTable(sheet, req) {
  const table = req.updateTable && req.updateTable.table;
  if (!table) return;
  const target = (sheet.tables || []).find(t => t.tableId === table.tableId);
  if (target && table.columnProperties) target.columnProperties = clone(table.columnProperties);
}

function applyUpdateCells(sheet, req, setCell) {
  const { range, rows } = req.updateCells || {};
  if (!range || !rows) return;
  const startRow = range.startRowIndex || 0;
  const startCol = range.startColumnIndex || 0;
  rows.forEach((row, i) => {
    ((row && row.values) || []).forEach((cell, j) => {
      const v = cell && cell.userEnteredValue;
      if (!v || Object.keys(v).length === 0) {
        setCell(sheet, startRow + i + 1, startCol + j + 1, '');
        return;
      }
      const val = v.formulaValue != null ? v.formulaValue
        : (v.stringValue != null ? v.stringValue
          : (v.numberValue != null ? v.numberValue
            : (v.boolValue != null ? v.boolValue : '')));
      setCell(sheet, startRow + i + 1, startCol + j + 1, val);
    });
  });
}

function applySetDataValidation(sheet, req, fmt) {
  const r = req.setDataValidation.range;
  for (let row = r.startRowIndex || 0; row < r.endRowIndex; row++) {
    for (let col = r.startColumnIndex || 0; col < r.endColumnIndex; col++) {
      fmt.setValidation(sheet, row, col, req.setDataValidation.rule);
    }
  }
}

function applyDuplicateSheet(state, src, d) {
  const nextId = state.sheets.reduce((m, s) => Math.max(m, s.sheetId), 0) + 1;
  const title = d.newSheetName || `Copy of ${src.title}`;
  const sheet = {
    sheetId: nextId,
    title,
    index: state.sheets.length,
    hidden: !!src.hidden,
    rowCount: src.rowCount,
    tables: clone(src.tables || []),
    protectedRanges: clone(src.protectedRanges || []).map(p => {
      if (p && p.range) p.range.sheetId = nextId;
      return p;
    }),
    grid: (src.grid || []).map(r => r.slice()),
    bg: cloneMap(src.bg),
    fmt: cloneMap(src.fmt),
    extra: cloneMap(src.extra),
    dv: cloneMap(src.dv)
  };
  state.sheets.push(sheet);
  return sheet;
}

function applyUpdateSheetProperties(sheet, req) {
  const p = (req.updateSheetProperties && req.updateSheetProperties.properties) || {};
  if (p.title) sheet.title = p.title;
  if (p.hidden != null) sheet.hidden = !!p.hidden;
}

module.exports = {
  applyUpdateTable, applyUpdateCells, applySetDataValidation,
  applyDuplicateSheet, applyUpdateSheetProperties
};
