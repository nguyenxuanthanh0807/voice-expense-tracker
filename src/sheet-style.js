// =====================================================
// SHEET-STYLE — màu + hàm dựng request format dùng chung
//
// Trước đây các hằng màu và 3 hàm dựng request nằm trong sheet-create.js.
// Tách ra đây để sheet-create.js và sheet-plan.js cùng dùng, tránh lặp code
// và giữ mỗi file dưới 350 dòng.
// =====================================================

const VND_FORMAT = { type: 'CURRENCY', pattern: '#,##0 "đ"' };
const PERCENT_FORMAT = { type: 'PERCENT', pattern: '0%' };
const TIME_FORMAT = { type: 'TIME', pattern: 'hh:mm' };
// Giống DATE_ONLY_FORMAT ở src/time.js. Khai báo lại ở đây để module này
// không kéo theo src/config.js (test hàm thuần không cần env).
const DATE_TEXT_FORMAT = { type: 'DATE', pattern: 'dd/mm/yyyy' };

const HEADER_BG = { red: 0.26, green: 0.35, blue: 0.65 };
const SECTION_BG = { red: 0.93, green: 0.95, blue: 1 };
const HEADER_ROW_BG = { red: 0.88, green: 0.92, blue: 0.99 };
const TOTAL_BG = { red: 0.94, green: 0.98, blue: 0.94 };
const INPUT_BG = { red: 1, green: 0.97, blue: 0.86 };
const WHITE = { red: 1, green: 1, blue: 1 };

/** repeatCell: áp 1 format cho vùng r1..r2 (0-based, end exclusive) / c1..c2 */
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

/** setDataValidation: gắn dropdown/checkbox cho vùng */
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

/** columnWidth: đổi độ rộng 1 cột (0-based) */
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

module.exports = {
  VND_FORMAT, PERCENT_FORMAT, TIME_FORMAT, DATE_TEXT_FORMAT,
  HEADER_BG, SECTION_BG, HEADER_ROW_BG, TOTAL_BG, INPUT_BG, WHITE,
  repeatCell, setValidation, columnWidth
};
