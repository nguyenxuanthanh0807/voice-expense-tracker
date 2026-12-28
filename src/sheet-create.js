// =====================================================
// SHEET-CREATE — tạo tab mới từ mẫu (du lịch / trống)
//
// Du lịch: nhân bản từ 2 tab gốc ĐÀ LẠT (sheet-clone.js).
// Trống: tạo 1 tab dữ liệu cơ bản như trước.
// Chỉ THÊM tab mới; lỗi giữa chừng thì xoá đúng tab vừa tạo.
// =====================================================

const { SPREADSHEET_ID } = require('./config');
const {
  getSpreadsheetMeta, invalidateMetaCache, invalidateValuesCache
} = require('./sheets-client');
const { normalizeCell, colLetter } = require('./tables');
const { buildTemplate } = require('./sheet-templates');
const { DATE_TIME_FORMAT } = require('./time');
const {
  VND_FORMAT, HEADER_BG, WHITE,
  repeatCell, setValidation, columnWidth
} = require('./sheet-style');
const { cloneTravelSheet, deleteSheets } = require('./sheet-clone');
const { protectSheet } = require('./protect-apply');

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

  if (template === 'travel') {
    const result = await cloneTravelSheet(sheets, {
      name: tpl.name,
      dataTitle: tpl.dataTitle,
      summaryTitle: tpl.summaryTitle,
      meta
    });
    invalidateMetaCache();
    invalidateValuesCache(result.dataTitle);
    invalidateValuesCache(result.summaryTitle);
    // Bảo vệ công thức/tiêu đề của 2 tab vừa tạo (không làm hỏng việc tạo sổ nếu lỗi)
    try {
      const d = await protectSheet(sheets, result.dataTitle);
      const s = await protectSheet(sheets, result.summaryTitle);
      result.protectedRanges = (d.added || 0) + (s.added || 0);
    } catch (e) {
      console.error('Protect travel sheet warning:', e.message);
      result.protectedRanges = 0;
    }
    return result;
  }

  const res = await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests: [{ addSheet: { properties: { title: tpl.dataTitle } } }] }
  });
  const dataSheetId = res.data.replies?.[0]?.addSheet?.properties?.sheetId;
  if (dataSheetId == null) throw new Error('Không tạo được tab dữ liệu.');

  try {
    await setupDataSheet(sheets, dataSheetId, tpl);
  } catch (e) {
    await deleteSheets(sheets, [dataSheetId]).catch(() => {});
    throw e;
  }

  invalidateMetaCache();
  invalidateValuesCache(tpl.dataTitle);
  return {
    dataSheetId,
    dataTitle: tpl.dataTitle,
    summarySheetId: null,
    summaryTitle: null
  };
}

module.exports = { createSheetFromTemplate };
