// =====================================================
// FAKE-FORMAT — lưu/đọc định dạng + data validation cho Sheets giả
//
// Tách khỏi fake-sheets.js cho gọn: fake-sheets.js đang chạm trần dòng.
// Lưu: bg (backgroundColor), fmt (numberFormat), extra (font/border/căn lề…),
//      dv (dataValidation: checkbox/dropdown).
// =====================================================
'use strict';

function key(r, c) { return r + ',' + c; }

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function ensure(sheet) {
  if (!sheet.extra) sheet.extra = new Map();
  if (!sheet.dv) sheet.dv = new Map();
  return sheet;
}

function cellValue(sheet, r, c) {
  const row = sheet.grid[r - 1] || [];
  const v = row[c - 1];
  return v == null ? '' : v;
}

function isEmpty(v) {
  return String(v == null ? '' : v).trim() === '';
}

function setCell(sheet, r, c, v) {
  while (sheet.grid.length < r) sheet.grid.push([]);
  const row = sheet.grid[r - 1];
  while (row.length < c) row.push('');
  row[c - 1] = v;
}

/** userEnteredFormat đầy đủ của 1 ô (0-based) */
function formatAt(sheet, r0, c0) {
  ensure(sheet);
  const k = key(r0, c0);
  const out = {};
  const extra = sheet.extra.get(k);
  if (extra) Object.assign(out, clone(extra));
  const bg = sheet.bg.get(k);
  if (bg) out.backgroundColor = clone(bg);
  const fmt = sheet.fmt.get(k);
  if (fmt) out.numberFormat = clone(fmt);
  return out;
}

function validationOf(sheet, r0, c0) {
  ensure(sheet);
  return clone(sheet.dv.get(key(r0, c0)));
}

function setBg(sheet, r0, c0, color) {
  ensure(sheet);
  if (color) sheet.bg.set(key(r0, c0), clone(color));
  else sheet.bg.delete(key(r0, c0));
}

function setFormat(sheet, r0, c0, patch) {
  ensure(sheet);
  const k = key(r0, c0);
  const rest = {};
  Object.keys(patch || {}).forEach(p => {
    if (p === 'backgroundColor') sheet.bg.set(k, clone(patch[p]));
    else if (p === 'numberFormat') sheet.fmt.set(k, clone(patch[p]));
    else rest[p] = patch[p];
  });
  if (Object.keys(rest).length) {
    const prev = sheet.extra.get(k) || {};
    sheet.extra.set(k, Object.assign({}, prev, clone(rest)));
  }
}

function setValidation(sheet, r0, c0, dv) {
  ensure(sheet);
  if (dv) sheet.dv.set(key(r0, c0), clone(dv));
  else sheet.dv.delete(key(r0, c0));
}

/** Dựng rowData cho spreadsheets.get(includeGridData: true) */
function buildRowData(sheet, r1, endRow, c1, endCol) {
  ensure(sheet);
  const rowData = [];
  for (let r = r1; r <= endRow; r++) {
    const values = [];
    for (let c = c1; c <= endCol; c++) {
      const uf = formatAt(sheet, r - 1, c - 1);
      const dv = sheet.dv.get(key(r - 1, c - 1));
      const cell = {};
      if (Object.keys(uf).length) cell.userEnteredFormat = uf;
      if (dv) cell.dataValidation = dv;
      values.push(cell);
    }
    rowData.push({ values });
  }
  return rowData;
}

function fieldWanted(fields, prop) {
  const f = String(fields || '');
  if (!f || f === '*' || f === 'userEnteredFormat') return true;
  const paren = /userEnteredFormat\(([^)]*)\)/.exec(f);
  if (paren) return paren[1].split(',').map(s => s.trim()).includes(prop);
  return f.includes('userEnteredFormat.' + prop);
}

function applyRepeatCell(sheet, req) {
  ensure(sheet);
  const { range, cell, fields } = req.repeatCell;
  const uf = (cell && cell.userEnteredFormat) || {};
  for (let r = range.startRowIndex || 0; r < range.endRowIndex; r++) {
    for (let c = range.startColumnIndex || 0; c < range.endColumnIndex; c++) {
      const k = key(r, c);
      if (fieldWanted(fields, 'backgroundColor') && uf.backgroundColor) {
        sheet.bg.set(k, clone(uf.backgroundColor));
      }
      if (fieldWanted(fields, 'numberFormat') && uf.numberFormat) {
        sheet.fmt.set(k, clone(uf.numberFormat));
      }
      const rest = {};
      Object.keys(uf).forEach(p => {
        if (p === 'backgroundColor' || p === 'numberFormat') return;
        if (fieldWanted(fields, p)) rest[p] = clone(uf[p]);
      });
      if (Object.keys(rest).length) {
        const prev = sheet.extra.get(k) || {};
        sheet.extra.set(k, Object.assign({}, prev, rest));
      }
    }
  }
}

function copyMapEntry(map, sk, dk, replace) {
  if (map.has(sk)) map.set(dk, clone(map.get(sk)));
  else if (replace) map.delete(dk);
}

function applyCopyPaste(sheet, req) {
  ensure(sheet);
  const { source, destination } = req.copyPaste;
  const type = req.copyPaste.pasteType || 'PASTE_NORMAL';
  const rows = destination.endRowIndex - destination.startRowIndex;
  const cols = destination.endColumnIndex - destination.startColumnIndex;
  const copyValues = type !== 'PASTE_FORMAT' && type !== 'PASTE_DATA_VALIDATION' &&
    type !== 'PASTE_CONDITIONAL_FORMATTING';
  const copyFormat = type !== 'PASTE_VALUES' && type !== 'PASTE_FORMULA' &&
    type !== 'PASTE_DATA_VALIDATION' && type !== 'PASTE_CONDITIONAL_FORMATTING';
  const copyDv = type === 'PASTE_NORMAL' || type === 'PASTE_DATA_VALIDATION';
  const replace = type === 'PASTE_FORMAT' || type === 'PASTE_DATA_VALIDATION';

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const sr = source.startRowIndex + i + 1;
      const sc = source.startColumnIndex + j + 1;
      const dr = destination.startRowIndex + i + 1;
      const dc = destination.startColumnIndex + j + 1;
      if (copyValues) {
        const v = cellValue(sheet, sr, sc);
        if (!isEmpty(v)) setCell(sheet, dr, dc, clone(v));
      }
      const sk = key(sr - 1, sc - 1);
      const dk = key(dr - 1, dc - 1);
      if (copyFormat) {
        copyMapEntry(sheet.bg, sk, dk, replace);
        copyMapEntry(sheet.fmt, sk, dk, replace);
        copyMapEntry(sheet.extra, sk, dk, replace);
      }
      if (copyDv) copyMapEntry(sheet.dv, sk, dk, type === 'PASTE_DATA_VALIDATION');
    }
  }
}

/** Dịch mọi map định dạng khi chèn/xoá dòng */
function shiftMaps(sheet, startIndex, delta) {
  ensure(sheet);
  [sheet.bg, sheet.fmt, sheet.extra, sheet.dv].forEach(map => {
    const next = new Map();
    for (const [k, v] of map) {
      const [r, c] = k.split(',').map(Number);
      next.set(r >= startIndex ? key(r + delta, c) : k, v);
    }
    map.clear();
    for (const [k, v] of next) map.set(k, v);
  });
}

module.exports = {
  formatAt, validationOf, setBg, setFormat, setValidation,
  buildRowData, applyRepeatCell, applyCopyPaste, shiftMaps
};
