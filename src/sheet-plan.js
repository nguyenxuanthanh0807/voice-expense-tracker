// =====================================================
// SHEET-PLAN — khối "KẾ HOẠCH CHI TIẾT" của tab du lịch
//
// Hàm THUẦN: chỉ dựng dòng + yêu cầu format, không gọi Google API.
// Dùng cho cả tab tạo mới (sheet-create.js) và tab có sẵn
// (scripts/add-travel-plan.js).
//
// Cột A–H: Ngày | Giờ | Hoạt động | Địa điểm | Nhóm | Dự kiến | Ai trả | Ghi chú
// Cột "Dự kiến" của bảng THEO NHÓM (phía trên) = SUMIF theo cột Nhóm ở đây.
// =====================================================

const {
  SECTION_BG, HEADER_ROW_BG, TOTAL_BG, INPUT_BG,
  VND_FORMAT, TIME_FORMAT, DATE_TEXT_FORMAT,
  repeatCell, setValidation, columnWidth
} = require('./sheet-style');

const PLAN_HEADERS = [
  'Ngày', 'Giờ', 'Hoạt động', 'Địa điểm', 'Nhóm', 'Dự kiến', 'Ai trả', 'Ghi chú'
];
const PLAN_INPUT_ROWS = 24;
const PLAN_WIDTHS = [200, 110, 210, 150, 170, 130, 90, 240];

/** Dòng "mồi" giữ nguyên số dự kiến đang có khi chuyển sang bảng plan */
function seedRow(seed) {
  return [
    '', '', seed.nhom, '', seed.nhom,
    Number(seed.amount) || 0, '', seed.ghiChu || 'chưa chi tiết'
  ];
}

/**
 * Dựng khối kế hoạch chi tiết (A:H) bắt đầu bằng tiêu đề ở `titleRow`.
 * @param {object} opts
 * @param {number} opts.titleRow   dòng tiêu đề "KẾ HOẠCH CHI TIẾT"
 * @param {number} [opts.catTotalRow] dòng "Tổng cộng" của bảng THEO NHÓM (để kiểm tra)
 * @param {Array} [opts.seeds]     [{ nhom, amount, ghiChu }]
 */
function planBlock({ titleRow, catTotalRow, seeds = [] } = {}) {
  if (!Number.isFinite(titleRow) || titleRow < 1) {
    throw new Error('planBlock: titleRow không hợp lệ');
  }
  const hintRow = titleRow + 1;
  const headerRow = titleRow + 2;
  const firstRow = headerRow + 1;
  const lastRow = firstRow + PLAN_INPUT_ROWS - 1;
  const totalRow = lastRow + 1;

  const rows = [
    ['KẾ HOẠCH CHI TIẾT'],
    ['Chọn Nhóm từ danh sách; cột Dự kiến tự cộng vào bảng THEO NHÓM ở trên.'],
    PLAN_HEADERS.slice()
  ];
  for (let i = 0; i < PLAN_INPUT_ROWS; i++) {
    rows.push(seeds[i] ? seedRow(seeds[i]) : Array(8).fill(''));
  }

  const F = `$F$${firstRow}:$F$${lastRow}`;
  const check = catTotalRow
    ? `=IF($F$${totalRow}=$B$${catTotalRow};"✓ Đã cộng đủ vào THEO NHÓM";` +
      `"⚠ Lệch "&TEXT($F$${totalRow}-$B$${catTotalRow};"#,##0")&" — có dòng chưa chọn Nhóm")`
    : '';
  rows.push(['Tổng plan', '', '', '', '', `=SUM(${F})`, '', check]);

  return { rows, titleRow, hintRow, headerRow, firstRow, lastRow, totalRow, catTotalRow };
}

/** Công thức "Dự kiến" cho 1 dòng nhóm (trỏ vào khối plan cùng tab) */
function planSumFormula(plan, catRow) {
  return `=SUMIF($E$${plan.firstRow}:$E$${plan.lastRow};A${catRow};` +
    `$F$${plan.firstRow}:$F$${plan.lastRow})`;
}

/**
 * Request format cho khối plan đã ghi vào Sheet.
 * @param {number} sheetId
 * @param {object} plan kết quả planBlock()
 * @param {{categories?: string[]}} [opts]
 */
function planFormatRequests(sheetId, plan, opts = {}) {
  const categories = opts.categories || [];
  const r0 = row => row - 1;
  const reqs = [];

  // Tiêu đề khối
  reqs.push(repeatCell(sheetId, r0(plan.titleRow), plan.titleRow, 0, 8, {
    userEnteredFormat: { backgroundColor: SECTION_BG, textFormat: { bold: true } }
  }, 'userEnteredFormat(backgroundColor,textFormat)'));

  // Dòng gợi ý
  reqs.push(repeatCell(sheetId, r0(plan.hintRow), plan.hintRow, 0, 8, {
    userEnteredFormat: {
      textFormat: { italic: true, fontSize: 9 },
      wrapStrategy: 'WRAP'
    }
  }, 'userEnteredFormat(textFormat,wrapStrategy)'));

  // Header
  reqs.push(repeatCell(sheetId, r0(plan.headerRow), plan.headerRow, 0, 8, {
    userEnteredFormat: {
      backgroundColor: HEADER_ROW_BG,
      textFormat: { bold: true },
      horizontalAlignment: 'CENTER',
      wrapStrategy: 'WRAP'
    }
  }, 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,wrapStrategy)'));

  // Vùng nhập: nền nhạt + tự xuống dòng
  reqs.push(repeatCell(sheetId, r0(plan.firstRow), plan.lastRow, 0, 8, {
    userEnteredFormat: {
      backgroundColor: INPUT_BG,
      wrapStrategy: 'WRAP',
      verticalAlignment: 'MIDDLE'
    }
  }, 'userEnteredFormat(backgroundColor,wrapStrategy,verticalAlignment)'));

  // Định dạng số: Ngày (A), Giờ (B), Dự kiến (F)
  reqs.push(repeatCell(sheetId, r0(plan.firstRow), plan.totalRow, 0, 1, {
    userEnteredFormat: { numberFormat: DATE_TEXT_FORMAT }
  }, 'userEnteredFormat.numberFormat'));
  reqs.push(repeatCell(sheetId, r0(plan.firstRow), plan.totalRow, 1, 2, {
    userEnteredFormat: { numberFormat: TIME_FORMAT }
  }, 'userEnteredFormat.numberFormat'));
  reqs.push(repeatCell(sheetId, r0(plan.firstRow), plan.totalRow, 5, 6, {
    userEnteredFormat: { numberFormat: VND_FORMAT }
  }, 'userEnteredFormat.numberFormat'));

  // Dòng tổng
  reqs.push(repeatCell(sheetId, r0(plan.totalRow), plan.totalRow, 0, 8, {
    userEnteredFormat: { backgroundColor: TOTAL_BG, textFormat: { bold: true } }
  }, 'userEnteredFormat(backgroundColor,textFormat)'));

  // Dropdown Nhóm (chỉ các nhóm đang có ở bảng THEO NHÓM) + Ai trả
  if (categories.length > 0) {
    reqs.push(setValidation(sheetId, r0(plan.firstRow), plan.lastRow, 4, 5, {
      condition: {
        type: 'ONE_OF_LIST',
        values: categories.map(v => ({ userEnteredValue: v }))
      },
      showCustomUi: true,
      strict: false
    }));
  }
  reqs.push(setValidation(sheetId, r0(plan.firstRow), plan.lastRow, 6, 7, {
    condition: {
      type: 'ONE_OF_LIST',
      values: [{ userEnteredValue: 'Anh' }, { userEnteredValue: 'Em' }]
    },
    showCustomUi: true,
    strict: false
  }));

  // Độ rộng cột A–H (dùng chung cho cả tab)
  PLAN_WIDTHS.forEach((w, i) => reqs.push(columnWidth(sheetId, i, w)));

  return reqs;
}

module.exports = {
  PLAN_HEADERS, PLAN_INPUT_ROWS, PLAN_WIDTHS,
  planBlock, planSumFormula, planFormatRequests
};
