// =====================================================
// SHEET-CLONE — nhân bản sổ du lịch từ 2 tab gốc ĐÀ LẠT
//
// Hàm thuần: rewriteSheetRefs, planSummaryEdits (test không cần mạng).
// Hàm I/O: cloneTravelSheet (gọi Google Sheets API).
// =====================================================

const { SPREADSHEET_ID } = require('./config');
const { foldVN, quoteTitle, TRAVEL_GOLDEN } = require('./sheet-templates');
const { setValidation, repeatCell } = require('./sheet-style');

const DATA_CLEAR_RANGE = 'A2:Z';
const SUMMARY_READ_RANGE = 'A1:Z';

/** Đổi mọi tham chiếu tab dữ liệu cũ sang tab mới trong 1 công thức */
function rewriteSheetRefs(value, fromTitle, toTitle) {
  if (typeof value !== 'string' || !value.startsWith('=')) return value;
  const fromQ = quoteTitle(fromTitle);
  const toQ = quoteTitle(toTitle);
  let out = value.split(fromQ).join(toQ);
  const fromPlain = String(fromTitle) + '!';
  if (out.includes(fromPlain)) {
    const toPlain = /\s/.test(String(toTitle)) ? toQ : String(toTitle);
    out = out.split(fromPlain).join(toPlain + '!');
  }
  return out;
}

function cellText(v) {
  return v == null ? '' : String(v);
}

function isFormula(v) {
  return typeof v === 'string' && v.startsWith('=');
}

/** Tìm khối KẾ HOẠCH CHI TIẾT trong mảng values (0-based row) */
function findPlanBlock(values) {
  const rows = Array.isArray(values) ? values : [];
  let planTitle = null;
  rows.forEach((row, r) => {
    (row || []).forEach((v, c) => {
      if (foldVN(cellText(v)) === 'ke hoach chi tiet') planTitle = { r, c };
    });
  });
  if (!planTitle) throw new Error('Tab tổng kết mẫu thiếu khối "KẾ HOẠCH CHI TIẾT".');

  let headerRow = -1;
  for (let r = planTitle.r + 1; r < Math.min(rows.length, planTitle.r + 5); r++) {
    const labels = (rows[r] || [])
      .slice(planTitle.c, planTitle.c + 8)
      .map(x => foldVN(cellText(x)));
    if (labels.includes('ngay') && labels.includes('gio') && labels.includes('hoat dong')) {
      headerRow = r;
      break;
    }
  }
  if (headerRow < 0) throw new Error('Tab tổng kết mẫu thiếu header KẾ HOẠCH CHI TIẾT.');

  let totalRow = -1;
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    for (let c = planTitle.c; c < planTitle.c + 8; c++) {
      if (foldVN(cellText(row[c])) === 'tong plan') { totalRow = r; break; }
    }
    if (totalRow >= 0) break;
  }
  if (totalRow < 0) throw new Error('Tab tổng kết mẫu thiếu dòng "Tổng plan".');

  return {
    titleRow: planTitle.r,
    titleCol: planTitle.c,
    headerRow,
    firstRow: headerRow + 1,
    lastRow: totalRow - 1,
    totalRow
  };
}

/**
 * Tính các ô cần sửa trên tab tổng kết vừa nhân bản.
 * Trả về [{ row, col, value }] (row 1-based, col 0-based; value null = xoá ô).
 */
function planSummaryEdits(values, { fromDataTitle, toDataTitle, tripName }) {
  const rows = Array.isArray(values) ? values : [];
  const map = new Map();
  const add = (row1, col0, value) => {
    map.set(`${row1}:${col0}`, { row: row1, col: col0, value });
  };

  // 1) Đổi tham chiếu 'DU LỊCH ĐÀ LẠT' → 'DU LỊCH <tên>' trong mọi công thức
  rows.forEach((row, r) => {
    (row || []).forEach((v, c) => {
      if (!isFormula(v)) return;
      const next = rewriteSheetRefs(v, fromDataTitle, toDataTitle);
      if (next !== v) add(r + 1, c, next);
    });
  });

  // 2) Tìm nhãn ô nhập
  const CLEAR_LABELS = new Set([
    'tu ngay', 'den ngay', 'anh gop', 'em gop', 'quy gop', 'ngan sach du kien'
  ]);
  let hasTrip = false;
  rows.forEach((row, r) => {
    (row || []).forEach((v, c) => {
      const label = foldVN(cellText(v));
      if (label === 'chuyen di') {
        add(r + 1, c + 1, tripName);
        hasTrip = true;
      } else if (CLEAR_LABELS.has(label)) {
        add(r + 1, c + 1, null);
      }
    });
  });
  if (!hasTrip) throw new Error('Tab tổng kết mẫu thiếu nhãn "Chuyến đi".');

  // 3) Xoá toàn bộ dòng nhập kế hoạch của chuyến cũ (giữ header + dòng tổng)
  const plan = findPlanBlock(rows);
  for (let r = plan.firstRow; r <= plan.lastRow; r++) {
    const row = rows[r] || [];
    for (let c = plan.titleCol; c < plan.titleCol + 8; c++) {
      if (cellText(row[c]).trim() !== '') add(r + 1, c, null);
    }
  }

  return Array.from(map.values());
}

/** Chuyển 1 edit thành request updateCells (giữ nguyên format/validation) */
function editToRequest(sheetId, edit) {
  let userEnteredValue = {};
  const v = edit.value;
  if (v === null || v === undefined) {
    userEnteredValue = {};
  } else if (isFormula(v)) {
    userEnteredValue = { formulaValue: v };
  } else if (typeof v === 'number') {
    userEnteredValue = { numberValue: v };
  } else if (typeof v === 'boolean') {
    userEnteredValue = { boolValue: v };
  } else {
    userEnteredValue = { stringValue: String(v) };
  }
  return {
    updateCells: {
      range: {
        sheetId,
        startRowIndex: edit.row - 1, endRowIndex: edit.row,
        startColumnIndex: edit.col, endColumnIndex: edit.col + 1
      },
      rows: [{ values: [{ userEnteredValue }] }],
      fields: 'userEnteredValue'
    }
  };
}

async function deleteSheets(sheets, ids) {
  const list = (ids || []).filter(x => x != null);
  if (list.length === 0) return;
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests: list.map(sheetId => ({ deleteSheet: { sheetId } })) }
  });
}

/** Gắn lại checkbox cột "Ai chi" sau khi xoá giá trị (values.clear có thể xoá validation) */
async function ensureCheckboxValidation(sheets, sheetId) {
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [
        setValidation(sheetId, 1, 1000, 3, 4, {
          condition: { type: 'BOOLEAN' },
          showCustomUi: true,
          strict: true
        }),
        repeatCell(sheetId, 1, 1000, 3, 4, { userEnteredValue: {} }, 'userEnteredValue')
      ]
    }
  });
}

/**
 * Tạo 2 tab du lịch mới bằng cách nhân bản tab gốc ĐÀ LẠT.
 * Xoá dữ liệu chuyến cũ, đổi tên chuyến + tham chiếu công thức sang tab mới.
 */
async function cloneTravelSheet(sheets, { name, dataTitle, summaryTitle, meta }) {
  const find = title => (meta || []).find(m => foldVN(m.title) === foldVN(title));
  const srcData = find(TRAVEL_GOLDEN.dataTitle);
  const srcSummary = find(TRAVEL_GOLDEN.summaryTitle);
  if (!srcData || !srcSummary) {
    const missing = [
      !srcData ? TRAVEL_GOLDEN.dataTitle : null,
      !srcSummary ? TRAVEL_GOLDEN.summaryTitle : null
    ].filter(Boolean).join(', ');
    throw new Error(`Không tìm thấy tab mẫu gốc: ${missing}.`);
  }

  const res = await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [
        {
          duplicateSheet: {
            sourceSheetId: srcData.sheetId,
            newSheetName: dataTitle
          }
        },
        {
          duplicateSheet: {
            sourceSheetId: srcSummary.sheetId,
            newSheetName: summaryTitle
          }
        }
      ]
    }
  });
  const replies = res.data.replies || [];
  const dataSheetId = replies[0]?.duplicateSheet?.properties?.sheetId;
  const summarySheetId = replies[1]?.duplicateSheet?.properties?.sheetId;
  if (dataSheetId == null || summarySheetId == null) {
    await deleteSheets(sheets, [dataSheetId, summarySheetId]).catch(() => {});
    throw new Error('Không nhân bản được tab mẫu gốc.');
  }

  try {
    await sheets.spreadsheets.values.batchClear({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        ranges: [`${quoteTitle(dataTitle)}!${DATA_CLEAR_RANGE}`]
      }
    });
    await ensureCheckboxValidation(sheets, dataSheetId);

    const vals = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${quoteTitle(summaryTitle)}!${SUMMARY_READ_RANGE}`,
      valueRenderOption: 'FORMULA'
    });
    const edits = planSummaryEdits(vals.data.values || [], {
      fromDataTitle: TRAVEL_GOLDEN.dataTitle,
      toDataTitle: dataTitle,
      tripName: name
    });
    const requests = edits.map(e => editToRequest(summarySheetId, e));
    if (requests.length > 0) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { requests }
      });
    }
    return { dataSheetId, dataTitle, summarySheetId, summaryTitle };
  } catch (e) {
    await deleteSheets(sheets, [dataSheetId, summarySheetId]).catch(() => {});
    throw e;
  }
}

module.exports = {
  rewriteSheetRefs, findPlanBlock, planSummaryEdits, editToRequest,
  cloneTravelSheet, deleteSheets, ensureCheckboxValidation
};
