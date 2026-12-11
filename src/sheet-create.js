// =====================================================
// SHEET-CREATE — tạo tab mới từ mẫu (du lịch / trống)
//
// Chỉ THÊM tab mới; không sửa tab cũ. Nếu lỗi giữa chừng thì xoá
// đúng các tab vừa tạo (không đụng tab khác).
// =====================================================

const { SPREADSHEET_ID } = require('./config');
const {
  getSpreadsheetMeta, invalidateMetaCache, invalidateValuesCache
} = require('./sheets-client');
const { normalizeCell, colLetter } = require('./tables');
const { buildTemplate } = require('./sheet-templates');
const { DATE_ONLY_FORMAT, DATE_TIME_FORMAT } = require('./time');

const VND_FORMAT = { type: 'CURRENCY', pattern: '#,##0 "đ"' };
const PERCENT_FORMAT = { type: 'PERCENT', pattern: '0%' };
const HEADER_BG = { red: 0.26, green: 0.35, blue: 0.65 };
const SECTION_BG = { red: 0.93, green: 0.95, blue: 1 };
const HEADER_ROW_BG = { red: 0.88, green: 0.92, blue: 0.99 };
const TOTAL_BG = { red: 0.94, green: 0.98, blue: 0.94 };
const INPUT_BG = { red: 1, green: 0.97, blue: 0.86 };
const WHITE = { red: 1, green: 1, blue: 1 };

function repeatCell(sheetId, r1, r2, c1, c2, cell, fields) {
  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex: r1, endRowIndex: r2,
        startColumnIndex: c1, endColumnIndex: c2
      },
      cell,
      fields
    }
  };
}

function setValidation(sheetId, r1, r2, c1, c2, rule) {
  return {
    setDataValidation: {
      range: {
        sheetId,
        startRowIndex: r1, endRowIndex: r2,
        startColumnIndex: c1, endColumnIndex: c2
      },
      rule
    }
  };
}

function columnWidth(sheetId, index, pixelSize) {
  return {
    updateDimensionProperties: {
      range: {
        sheetId, dimension: 'COLUMNS',
        startIndex: index, endIndex: index + 1
      },
      properties: { pixelSize },
      fields: 'pixelSize'
    }
  };
}

async function deleteSheets(sheets, ids) {
  if (!ids || ids.length === 0) return;
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: ids.map(sheetId => ({ deleteSheet: { sheetId } }))
    }
  });
}

async function setupDataSheet(sheets, sheetId, tpl) {
  const lastCol = colLetter(tpl.dataHeaders.length);
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${tpl.dataTitle}'!A1:${lastCol}1`,
    valueInputOption: 'RAW',
    requestBody: { values: [tpl.dataHeaders] }
  });

  const requests = [
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
        fields: 'gridProperties.frozenRowCount'
      }
    },
    repeatCell(sheetId, 0, 1, 0, tpl.dataHeaders.length, {
      userEnteredFormat: {
        backgroundColor: HEADER_BG,
        textFormat: { bold: true, foregroundColor: WHITE },
        horizontalAlignment: 'CENTER',
        verticalAlignment: 'MIDDLE'
      }
    }, 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)'),
    repeatCell(sheetId, 1, 1000, 0, 1, {
      userEnteredFormat: { numberFormat: DATE_TIME_FORMAT }
    }, 'userEnteredFormat.numberFormat'),
    repeatCell(sheetId, 1, 1000, 2, 3, {
      userEnteredFormat: { numberFormat: VND_FORMAT }
    }, 'userEnteredFormat.numberFormat'),
    // Checkbox cho cột "Ai chi". Đặt cả cột để tiện thêm dòng tay, nhưng
    // Google trả FALSE cho mọi ô checkbox trống → phải xoá giá trị các dòng
    // bên dưới (giữ validation), chỉ để FALSE ở dòng dữ liệu đầu tiên.
    setValidation(sheetId, 1, 1000, 3, 4, {
      condition: { type: 'BOOLEAN' },
      showCustomUi: true,
      strict: true
    }),
    repeatCell(sheetId, 2, 1000, 3, 4, { userEnteredValue: {} }, 'userEnteredValue')
  ];

  if (tpl.categories.length > 0) {
    requests.push(setValidation(sheetId, 1, 1000, 4, 5, {
      condition: {
        type: 'ONE_OF_LIST',
        values: tpl.categories.map(v => ({ userEnteredValue: v }))
      },
      showCustomUi: true,
      strict: false
    }));
  }

  const widths = [120, 260, 130, 90, 150, 220];
  widths.slice(0, tpl.dataHeaders.length).forEach((w, i) => {
    requests.push(columnWidth(sheetId, i, w));
  });

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
}

async function setupSummarySheet(sheets, sheetId, tpl) {
  const s = tpl.summary;
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${tpl.summaryTitle}'!A1:E${s.rows.length}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: s.rows }
  });

  if (s.unassignedFormula && s.unassignedStartRow) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${tpl.summaryTitle}'!A${s.unassignedStartRow}`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [[s.unassignedFormula]] }
    });
  }

  const requests = [
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
        fields: 'gridProperties.frozenRowCount'
      }
    },
    columnWidth(sheetId, 0, 200),
    columnWidth(sheetId, 1, 140),
    columnWidth(sheetId, 2, 140),
    columnWidth(sheetId, 3, 130),
    columnWidth(sheetId, 4, 220),
    {
      mergeCells: {
        range: {
          sheetId, startRowIndex: 0, endRowIndex: 1,
          startColumnIndex: 0, endColumnIndex: 5
        },
        mergeType: 'MERGE_ALL'
      }
    },
    repeatCell(sheetId, 0, 1, 0, 5, {
      userEnteredFormat: {
        backgroundColor: HEADER_BG,
        textFormat: { bold: true, fontSize: 14, foregroundColor: WHITE },
        horizontalAlignment: 'CENTER',
        verticalAlignment: 'MIDDLE'
      }
    }, 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)')
  ];

  s.sectionRows.forEach(row1 => {
    const r = row1 - 1;
    requests.push(repeatCell(sheetId, r, r + 1, 0, 5, {
      userEnteredFormat: { backgroundColor: SECTION_BG, textFormat: { bold: true } }
    }, 'userEnteredFormat(backgroundColor,textFormat)'));
  });

  if (s.headerRow) {
    const r = s.headerRow - 1;
    requests.push(repeatCell(sheetId, r, r + 1, 0, 5, {
      userEnteredFormat: {
        backgroundColor: HEADER_ROW_BG,
        textFormat: { bold: true },
        horizontalAlignment: 'CENTER'
      }
    }, 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)'));
  }

  if (s.unassignedHeaderRow) {
    const r = s.unassignedHeaderRow - 1;
    requests.push(repeatCell(sheetId, r, r + 1, 0, 3, {
      userEnteredFormat: {
        backgroundColor: HEADER_ROW_BG,
        textFormat: { bold: true },
        horizontalAlignment: 'CENTER'
      }
    }, 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)'));
  }

  if (s.unassignedStartRow) {
    const r = s.unassignedStartRow - 1;
    requests.push(repeatCell(sheetId, r, r + 30, 0, 1, {
      userEnteredFormat: { numberFormat: DATE_ONLY_FORMAT }
    }, 'userEnteredFormat.numberFormat'));
    requests.push(repeatCell(sheetId, r, r + 30, 2, 3, {
      userEnteredFormat: { numberFormat: VND_FORMAT }
    }, 'userEnteredFormat.numberFormat'));
  }

  s.inputRows.forEach(row1 => {
    const r = row1 - 1;
    const isDate = row1 === s.fromRow || row1 === s.toRow;
    requests.push(repeatCell(sheetId, r, r + 1, 1, 2, {
      userEnteredFormat: {
        backgroundColor: INPUT_BG,
        numberFormat: isDate ? DATE_ONLY_FORMAT : VND_FORMAT
      }
    }, 'userEnteredFormat(backgroundColor,numberFormat)'));
  });

  // B:D của bảng nhóm (gồm dòng tổng) là tiền
  requests.push(repeatCell(sheetId, s.categoryStart - 1, s.totalRows[0], 1, 4, {
    userEnteredFormat: { numberFormat: VND_FORMAT }
  }, 'userEnteredFormat.numberFormat'));

  // C của bảng người (gồm dòng tổng) là tiền
  requests.push(repeatCell(sheetId, s.payerStart - 1, s.payerTotal, 2, 3, {
    userEnteredFormat: { numberFormat: VND_FORMAT }
  }, 'userEnteredFormat.numberFormat'));

  requests.push(repeatCell(sheetId, s.percentRow - 1, s.percentRow, 1, 2, {
    userEnteredFormat: { numberFormat: PERCENT_FORMAT }
  }, 'userEnteredFormat.numberFormat'));

  (s.totalRows || []).forEach(row1 => {
    const r = row1 - 1;
    requests.push(repeatCell(sheetId, r, r + 1, 0, 5, {
      userEnteredFormat: { backgroundColor: TOTAL_BG, textFormat: { bold: true } }
    }, 'userEnteredFormat(backgroundColor,textFormat)'));
  });

  requests.push(repeatCell(sheetId, s.noteRow - 1, s.noteRow, 0, 5, {
    userEnteredFormat: { wrapStrategy: 'WRAP' }
  }, 'userEnteredFormat.wrapStrategy'));

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
}

/**
 * Tạo tab mới từ mẫu.
 * @returns {Promise<{dataSheetId:number,dataTitle:string,summarySheetId:number|null,summaryTitle:string|null}>}
 */
async function createSheetFromTemplate(sheets, { template, name }) {
  const built = buildTemplate(template, name);
  if (!built.ok) throw new Error(built.error);
  const tpl = built.template;

  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const titles = new Set(meta.map(m => normalizeCell(m.title)));
  if (titles.has(normalizeCell(tpl.dataTitle))) {
    throw new Error(`Tab "${tpl.dataTitle}" đã tồn tại.`);
  }
  if (tpl.summaryTitle && titles.has(normalizeCell(tpl.summaryTitle))) {
    throw new Error(`Tab "${tpl.summaryTitle}" đã tồn tại.`);
  }

  const addRequests = [{ addSheet: { properties: { title: tpl.dataTitle } } }];
  if (tpl.summaryTitle) {
    addRequests.push({ addSheet: { properties: { title: tpl.summaryTitle } } });
  }

  const res = await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests: addRequests }
  });
  const replies = res.data.replies || [];
  const dataSheetId = replies[0]?.addSheet?.properties?.sheetId;
  const summarySheetId = tpl.summaryTitle
    ? replies[1]?.addSheet?.properties?.sheetId
    : null;
  if (dataSheetId == null) throw new Error('Không tạo được tab dữ liệu.');

  try {
    await setupDataSheet(sheets, dataSheetId, tpl);
    if (tpl.summary && summarySheetId != null) {
      await setupSummarySheet(sheets, summarySheetId, tpl);
    }
  } catch (e) {
    await deleteSheets(sheets, [dataSheetId, summarySheetId].filter(x => x != null))
      .catch(() => {});
    throw e;
  }

  invalidateMetaCache();
  invalidateValuesCache(tpl.dataTitle);
  if (tpl.summaryTitle) invalidateValuesCache(tpl.summaryTitle);

  return {
    dataSheetId,
    dataTitle: tpl.dataTitle,
    summarySheetId,
    summaryTitle: tpl.summaryTitle
  };
}

module.exports = { createSheetFromTemplate };
