// =====================================================
// FAKE SHEETS — Google Sheets giả (in-memory) cho test route
//
// Chỉ hỗ trợ đúng những API mà app gọi tới:
//   spreadsheets.get / batchUpdate
//   spreadsheets.values.get / batchUpdate / update / append / batchClear
//
// Cách dùng (xem test-support/route-harness.js + test/routes-*.test.js):
//   const fake = require('../test-support/fake-sheets');
//   fake.install();                 // thay src/sheets-client TRƯỚC khi require server
//   fake.load(fixtures.workbook()); // nạp dữ liệu cho mỗi test
//
// An toàn: không có mạng, không đọc credentials, không thể chạm Sheet thật.
// =====================================================
'use strict';

const Module = require('module');

let state = { sheets: [], batchLog: [], valueWrites: [], appends: [] };
// Số lần app xoá cache metadata (writer gọi sau khi chèn dòng) — dùng cho test.
let metaInvalidations = 0;
// Lỗi giả để test nhánh 500/503 (xem test/routes-read.test.js)
let forcedError = null;

// ---------- A1 notation ----------
function colToIndex(letters) {
  let n = 0;
  for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function key(r, c) { return r + ',' + c; }

/** "'Tên tab'!A1:J" → { title, r1, c1, r2, c2 } (1-based; null = mở) */
function parseA1(range) {
  const s = String(range == null ? '' : range).trim();
  const m = /^'?(.+?)'?!\$?([A-Z]+)\$?(\d+)?(?::\$?([A-Z]+)\$?(\d+)?)?$/i.exec(s);
  if (!m) throw new Error('Range không hợp lệ: ' + range);
  const hasColon = s.includes(':');
  return {
    title: m[1],
    c1: colToIndex(m[2]),
    r1: m[3] ? Number(m[3]) : 1,
    c2: m[4] ? colToIndex(m[4]) : (hasColon ? null : colToIndex(m[2])),
    r2: m[5] ? Number(m[5]) : (hasColon ? null : (m[3] ? Number(m[3]) : 1))
  };
}

// ---------- Truy cập state ----------
function sheetByTitle(title) {
  return state.sheets.find(s => s.title === String(title));
}

function sheetById(id) {
  return state.sheets.find(s => s.sheetId === Number(id));
}

function requireSheet(title) {
  const s = sheetByTitle(title);
  if (!s) throw new Error('Không tìm thấy tab: ' + title);
  return s;
}

function ensureCell(sheet, r, c) {
  while (sheet.grid.length < r) sheet.grid.push([]);
  const row = sheet.grid[r - 1];
  while (row.length < c) row.push('');
  return row;
}

function cellValue(sheet, r, c) {
  const row = sheet.grid[r - 1] || [];
  const v = row[c - 1];
  return v == null ? '' : v;
}

function setCell(sheet, r, c, v) {
  ensureCell(sheet, r, c)[c - 1] = v;
}

function isEmpty(v) {
  return String(v == null ? '' : v).trim() === '';
}

function rowHasValue(row) {
  return (row || []).some(v => !isEmpty(v));
}

// ---------- Đọc / ghi values ----------
function readRange(range) {
  const { title, r1, c1, r2, c2 } = parseA1(range);
  const sheet = requireSheet(title);
  const endRow = r2 == null ? sheet.grid.length : Math.min(r2, sheet.grid.length);
  const out = [];

  for (let r = r1; r <= endRow; r++) {
    const row = sheet.grid[r - 1] || [];
    const endCol = c2 == null ? row.length : Math.min(c2, row.length);
    const vals = [];
    for (let c = c1; c <= endCol; c++) vals.push(cellValue(sheet, r, c));
    while (vals.length > 0 && isEmpty(vals[vals.length - 1])) vals.pop();
    out.push(vals);
  }
  // Sheets không trả các dòng rỗng ở cuối
  while (out.length > 0 && out[out.length - 1].every(isEmpty)) out.pop();
  return out;
}

function writeValues(sheet, r1, c1, values) {
  (values || []).forEach((row, i) => {
    (row || []).forEach((v, j) => setCell(sheet, r1 + i, c1 + j, v));
  });
}

function firstEmptyRow(sheet) {
  let r = 1;
  while (r <= sheet.grid.length && rowHasValue(sheet.grid[r - 1])) r++;
  return r;
}

// ---------- values.* ----------
async function valuesGet({ range }) {
  const values = readRange(range);
  return { data: values.length > 0 ? { values } : {} };
}

async function valuesBatchUpdate({ requestBody }) {
  for (const d of (requestBody && requestBody.data) || []) {
    const { title, r1, c1 } = parseA1(d.range);
    const sheet = requireSheet(title);
    writeValues(sheet, r1, c1, d.values);
    state.valueWrites.push({ range: d.range, values: d.values });
  }
  return { data: {} };
}

async function valuesUpdate({ range, requestBody }) {
  const { title, r1, c1 } = parseA1(range);
  const sheet = requireSheet(title);
  writeValues(sheet, r1, c1, (requestBody && requestBody.values) || []);
  state.valueWrites.push({ range, values: requestBody && requestBody.values });
  return { data: {} };
}

async function valuesAppend({ range, requestBody }) {
  const { title, c1 } = parseA1(range);
  const sheet = requireSheet(title);
  const startRow = firstEmptyRow(sheet);
  writeValues(sheet, startRow, c1, (requestBody && requestBody.values) || []);
  state.appends.push({ range, startRow });
  return { data: {} };
}

async function valuesBatchClear({ requestBody }) {
  for (const range of (requestBody && requestBody.ranges) || []) {
    const { title, r1, c1, r2, c2 } = parseA1(range);
    const sheet = requireSheet(title);
    const endRow = r2 == null ? sheet.grid.length : r2;
    const endCol = c2 == null ? (sheet.grid[r1 - 1] || []).length : c2;
    for (let r = r1; r <= endRow; r++) {
      for (let c = c1; c <= endCol; c++) setCell(sheet, r, c, '');
    }
  }
  return { data: {} };
}

// ---------- spreadsheets.get ----------
async function spreadsheetsGet({ ranges, includeGridData }) {
  if (!ranges || !includeGridData) {
    return {
      data: {
        sheets: state.sheets.map(s => ({
          properties: {
            sheetId: s.sheetId, title: s.title, index: s.index,
            hidden: !!s.hidden,
            gridProperties: { rowCount: s.rowCount }
          },
          tables: clone(s.tables)
        }))
      }
    };
  }

  const { title, r1, c1, r2, c2 } = parseA1(ranges[0]);
  const sheet = requireSheet(title);
  const endRow = r2 == null ? sheet.grid.length : Math.min(r2, sheet.grid.length);
  const endCol = c2 == null ? 10 : c2;
  const rowData = [];

  for (let r = r1; r <= endRow; r++) {
    const values = [];
    for (let c = c1; c <= endCol; c++) {
      const bg = sheet.bg.get(key(r - 1, c - 1));
      const fmt = sheet.fmt.get(key(r - 1, c - 1));
      const userEnteredFormat = {};
      if (bg) userEnteredFormat.backgroundColor = bg;
      if (fmt) userEnteredFormat.numberFormat = fmt;
      values.push(bg || fmt ? { userEnteredFormat } : {});
    }
    rowData.push({ values });
  }
  return { data: { sheets: [{ data: [{ rowData }] }] } };
}

// ---------- batchUpdate ----------
function shiftRows(map, startIndex, delta) {
  const next = new Map();
  for (const [k, v] of map) {
    const [r, c] = k.split(',').map(Number);
    next.set(r >= startIndex ? key(r + delta, c) : k, v);
  }
  map.clear();
  for (const [k, v] of next) map.set(k, v);
}

function applyInsertDimension(sheet, req) {
  const r = req.insertDimension.range;
  const count = Math.max(1, (r.endIndex || 0) - (r.startIndex || 0));
  sheet.grid.splice(r.startIndex, 0, ...Array.from({ length: count }, () => []));
  shiftRows(sheet.bg, r.startIndex, count);
  shiftRows(sheet.fmt, r.startIndex, count);
  sheet.rowCount += count;
}

function applyDeleteDimension(sheet, req) {
  const r = req.deleteDimension.range;
  const count = Math.max(1, (r.endIndex || 0) - (r.startIndex || 0));
  sheet.grid.splice(r.startIndex, count);
  shiftRows(sheet.bg, r.startIndex + count, -count);
  sheet.rowCount -= count;
}

function applyRepeatCell(sheet, req) {
  const { range, cell, fields } = req.repeatCell;
  const f = String(fields || '');
  const fmt = (cell && cell.userEnteredFormat) || {};
  for (let r = range.startRowIndex || 0; r < range.endRowIndex; r++) {
    for (let c = range.startColumnIndex || 0; c < range.endColumnIndex; c++) {
      if (f.includes('backgroundColor') && fmt.backgroundColor) {
        sheet.bg.set(key(r, c), fmt.backgroundColor);
      }
      if (f.includes('numberFormat') && fmt.numberFormat) {
        sheet.fmt.set(key(r, c), fmt.numberFormat);
      }
    }
  }
}

function applyCopyPaste(sheet, req) {
  const { source, destination } = req.copyPaste;
  const rows = destination.endRowIndex - destination.startRowIndex;
  const cols = destination.endColumnIndex - destination.startColumnIndex;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const v = cellValue(sheet, source.startRowIndex + i + 1, source.startColumnIndex + j + 1);
      if (isEmpty(v)) continue;
      setCell(sheet, destination.startRowIndex + i + 1, destination.startColumnIndex + j + 1, v);
    }
  }
}

function applyUpdateTable(sheet, req) {
  const table = req.updateTable && req.updateTable.table;
  if (!table) return;
  const target = (sheet.tables || []).find(t => t.tableId === table.tableId);
  if (target && table.columnProperties) target.columnProperties = clone(table.columnProperties);
}

function applyAppendCells(sheet, req) {
  const rows = (req.appendCells && req.appendCells.rows) || [];
  let last = 0;
  for (let i = 0; i < sheet.grid.length; i++) {
    if (rowHasValue(sheet.grid[i])) last = i + 1;
  }
  rows.forEach((r, i) => {
    ((r && r.values) || []).forEach((cell, c) => {
      const v = cell && cell.userEnteredValue;
      if (!v) return;
      const val = v.stringValue != null ? v.stringValue
        : (v.numberValue != null ? v.numberValue
          : (v.boolValue != null ? v.boolValue : ''));
      setCell(sheet, last + i + 1, c + 1, val);
    });
  });
}

function applyUpdateCells(sheet, req) {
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
      const val = v.stringValue != null ? v.stringValue
        : (v.numberValue != null ? v.numberValue
          : (v.boolValue != null ? v.boolValue : ''));
      setCell(sheet, startRow + i + 1, startCol + j + 1, val);
    });
  });
}

function applyDeleteSheet(req) {
  const id = req.deleteSheet && req.deleteSheet.sheetId;
  state.sheets = state.sheets.filter(s => s.sheetId !== id);
}

function applyAddSheet(req) {
  const title = req.addSheet.properties.title;
  const nextId = state.sheets.reduce((m, s) => Math.max(m, s.sheetId), 0) + 1;
  const sheet = {
    sheetId: nextId, title, index: state.sheets.length, rowCount: 1000, hidden: false,
    tables: [], grid: [], bg: new Map(), fmt: new Map()
  };
  state.sheets.push(sheet);
  return sheet;
}

async function spreadsheetsBatchUpdate({ requestBody }) {
  const requests = (requestBody && requestBody.requests) || [];
  state.batchLog.push(...clone(requests));
  const replies = [];

  for (const req of requests) {
    if (req.insertDimension) {
      const sheet = sheetById(req.insertDimension.range.sheetId);
      if (sheet) applyInsertDimension(sheet, req);
    } else if (req.deleteDimension) {
      const sheet = sheetById(req.deleteDimension.range.sheetId);
      if (sheet) applyDeleteDimension(sheet, req);
    } else if (req.repeatCell) {
      const sheet = sheetById(req.repeatCell.range.sheetId);
      if (sheet) applyRepeatCell(sheet, req);
    } else if (req.copyPaste) {
      const sheet = sheetById(req.copyPaste.destination.sheetId);
      if (sheet) applyCopyPaste(sheet, req);
    } else if (req.updateTable) {
      const sheet = state.sheets.find(s => (s.tables || []).some(t => t.tableId === req.updateTable.table.tableId));
      if (sheet) applyUpdateTable(sheet, req);
    } else if (req.appendCells) {
      const sheet = sheetById(req.appendCells.sheetId);
      if (sheet) applyAppendCells(sheet, req);
    } else if (req.updateCells) {
      const sheet = sheetById(req.updateCells.range.sheetId);
      if (sheet) applyUpdateCells(sheet, req);
    } else if (req.addSheet) {
      const sheet = applyAddSheet(req);
      replies.push({
        addSheet: {
          properties: { sheetId: sheet.sheetId, title: sheet.title, index: sheet.index }
        }
      });
    } else if (req.deleteSheet) {
      applyDeleteSheet(req);
      replies.push({ deleteSheet: {} });
    }
  }
  return { data: { replies } };
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

// ---------- Client + module thay thế ----------
const fakeClient = {
  spreadsheets: {
    get: spreadsheetsGet,
    batchUpdate: spreadsheetsBatchUpdate,
    values: {
      get: valuesGet,
      batchUpdate: valuesBatchUpdate,
      update: valuesUpdate,
      append: valuesAppend,
      batchClear: valuesBatchClear
    }
  }
};

const fakeSheetsClient = {
  SCOPES: [],
  META_FIELDS: '',
  loadServiceAccount: () => null,
  getServiceAccountEmail: () => null,
  getSheetsClient: () => fakeClient,
  invalidateMetaCache() { metaInvalidations++; },
  invalidateValuesCache() {},
  async getSpreadsheetMeta() {
    if (forcedError) throw forcedError;
    return state.sheets.map(s => ({
      sheetId: s.sheetId,
      title: s.title,
      index: s.index,
      hidden: !!s.hidden,
      rowCount: s.rowCount,
      protectedRanges: clone(s.protectedRanges || []),
      tables: clone(s.tables)
    }));
  },
  async listSheets() {
    return state.sheets.map(s => ({ sheetId: s.sheetId, title: s.title, index: s.index }));
  },
  async resolveSheetTitle(_sheets, gid) {
    const found = sheetById(gid);
    return (found || state.sheets[0] || {}).title;
  },
  async readAllValues(_sheets, title) {
    return readRange(`'${title}'!A1:J`);
  }
};

/** Thay src/sheets-client bằng bản giả — gọi TRƯỚC khi require('../server') */
function install() {
  const fakePath = require.resolve('../src/sheets-client');
  const mod = new Module(fakePath, null);
  mod.filename = fakePath;
  mod.loaded = true;
  mod.exports = fakeSheetsClient;
  require.cache[fakePath] = mod;
  return fakeSheetsClient;
}

// ---------- API cho test ----------
function load(sheets) {
  metaInvalidations = 0;
  forcedError = null;
  state = {
    sheets: (sheets || []).map((s, i) => ({
      sheetId: s.sheetId,
      title: s.title,
      index: s.index == null ? i : s.index,
      hidden: !!s.hidden,
      rowCount: s.rowCount || Math.max(1000, (s.rows || []).length + 10),
      tables: clone(s.tables || []),
      protectedRanges: clone(s.protectedRanges || []),
      grid: (s.rows || []).map(r => r.slice()),
      bg: new Map(),
      fmt: new Map()
    })),
    batchLog: [],
    valueWrites: [],
    appends: []
  };
}

module.exports = {
  install,
  load,
  getState: () => state,
  metaInvalidationCount: () => metaInvalidations,
  forceError: err => { forcedError = err; },
  sheet: title => sheetByTitle(title),
  cell: (title, r, c) => cellValue(requireSheet(title), r + 1, c + 1),
  setCell: (title, r, c, v) => setCell(requireSheet(title), r + 1, c + 1, v),
  bgAt: (title, r, c) => requireSheet(title).bg.get(key(r, c)),
  parseA1, client: fakeClient
};
