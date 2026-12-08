// =====================================================
// FIXTURES — dữ liệu mẫu cho test route (giống tab test thật)
//
// Tab test "Bản sao của THÁNG 12" có 1 bảng Google Sheets thật
// (TỔNG CHI TUẦN 04_2) + tab "Người Dùng" + tab "NHẬT KÝ".
// =====================================================
'use strict';

const TEST_GID = 470002712;
const USERS_GID = 1095318467;
const LOG_GID = 1126465873;
const SUMMARY_GID = 296881266;
const TEST_TITLE = 'Bản sao của THÁNG 12';
const USERS_TITLE = 'Người Dùng';
const LOG_TITLE = 'NHẬT KÝ';
const SUMMARY_TITLE = 'TỔNG KẾT';

const OWNER = 'owner@test.local';
const MEMBER = 'em@test.local';

const HEADER = [
  'NGÀY', 'Chi phí (Anh trả)', 'Chi phí (Em trả)', 'Tiền ứng (quỹ)',
  'Đã phê duyệt', 'Nội dung', 'Tiền chi', 'Ai Chi'
];

const LOG_HEADERS = [
  'Thời gian', 'Email', 'Tên', 'Hành động', 'Tab', 'Bảng', 'Dòng',
  'Ngày ghi', 'Nội dung', 'Số tiền', 'Chi tiết'
];

const USERS_HEADERS = ['Email', 'Tên', 'Vai trò', 'Trạng thái', 'Ghi chú'];

const TABLE_NAME = 'TỔNG CHI TUẦN 04_2';

/** Metadata Table giống Sheets API trả về (columnIndex tính từ cột đầu bảng) */
function tableMeta(endRowIndex, amountType) {
  return {
    name: TABLE_NAME,
    tableId: 'tbl-chi-04',
    range: {
      startRowIndex: 2, endRowIndex,
      startColumnIndex: 0, endColumnIndex: HEADER.length
    },
    columnProperties: HEADER.map((columnName, columnIndex) => ({
      columnIndex,
      columnName,
      columnType: columnIndex === 0 ? 'DATE'
        : columnIndex === 7 ? 'BOOLEAN'
          : columnIndex === 6 ? (amountType || 'CURRENCY')
            : 'TEXT'
    }))
  };
}

/** Dữ liệu mặc định: 1 dòng có sẵn + 1 dòng trống đã kéo công thức + dòng tổng */
function defaultRows() {
  return [
    ['TIỀN CHI'],
    [],
    HEADER.slice(),
    ['04/12/2026 15:34', '', 20000, '', 'Em', 'Xăng', 20000, false],
    ['', '=IF(H5=TRUE;G5;"0")', '=IF(H5=FALSE;G5;"0")', '', '', '', '', false],
    ['TỔNG', '=SUM(B4:B5)', '=SUM(C4:C5)', '', '', '', '', '']
  ];
}

/** Bảng không còn dòng trống → buộc app chèn dòng mới */
function rowsWithoutTemplate() {
  return [
    ['TIỀN CHI'],
    [],
    HEADER.slice(),
    ['04/12/2026 15:34', '', 20000, '', 'Em', 'Xăng', 20000, false],
    ['TỔNG', '=SUM(B4:B4)', '=SUM(C4:C4)', '', '', '', '', '']
  ];
}

/**
 * @param {object} opts
 * @param {Array}  opts.rows         toàn bộ dữ liệu tab test (0-based)
 * @param {string} opts.amountType   columnType của cột "Tiền chi" (mặc định CURRENCY)
 * @param {boolean} opts.template    có dòng trống kéo sẵn công thức? (mặc định true)
 * @param {string} opts.memberStatus trạng thái của tài khoản MEMBER (mặc định hoạt động)
 * @param {boolean} opts.noUsersSheet bỏ hẳn tab "Người Dùng"
 * @param {boolean} opts.noLogSheet   bỏ hẳn tab "NHẬT KÝ"
 * @param {boolean} opts.withSummarySheet thêm tab "TỔNG KẾT" (chỉ đọc)
 * @param {boolean} opts.protectDate  khoá (protected range) cột NGÀY của tab test
 */
function workbook(opts = {}) {
  const rows = opts.rows || (opts.template === false ? rowsWithoutTemplate() : defaultRows());
  const sheets = [
    {
      sheetId: TEST_GID,
      title: TEST_TITLE,
      rows,
      tables: [tableMeta(rows.length, opts.amountType)],
      protectedRanges: opts.protectDate
        ? [{
          range: {
            sheetId: TEST_GID,
            startRowIndex: 2, endRowIndex: 200,
            startColumnIndex: 0, endColumnIndex: 1
          }
        }]
        : []
    }
  ];

  if (!opts.noUsersSheet) {
    sheets.push({
      sheetId: USERS_GID,
      title: USERS_TITLE,
      rows: [
        USERS_HEADERS.slice(),
        [OWNER, 'Admin', 'owner', 'hoạt động', ''],
        [MEMBER, 'Em', 'editor', opts.memberStatus || 'hoạt động', '']
      ]
    });
  }

  if (!opts.noLogSheet) {
    sheets.push({
      sheetId: LOG_GID,
      title: LOG_TITLE,
      rows: [LOG_HEADERS.slice()]
    });
  }

  if (opts.withSummarySheet) {
    // Có bảng trông giống bảng chi phí, nhưng tab này CHỈ ĐỌC.
    sheets.push({
      sheetId: SUMMARY_GID,
      title: SUMMARY_TITLE,
      rows: [
        ['TỔNG KẾT THÁNG'],
        [],
        ['NGÀY', 'Nội dung', 'Tiền chi'],
        ['01/12/2026', 'Tổng thu', 100000],
        ['', 'Tổng chi', 50000]
      ]
    });
  }

  return sheets;
}

/** Workbook có sẵn 1 khoản vừa ghi (cùng nội dung + số tiền) để test chống trùng */
function workbookWithRecentDuplicate(note, amount, dateTime) {
  const rows = defaultRows();
  rows[3] = [dateTime, '', amount, '', 'Em', note, amount, false];
  return workbook({ rows });
}

module.exports = {
  TEST_GID, USERS_GID, LOG_GID, SUMMARY_GID,
  TEST_TITLE, USERS_TITLE, LOG_TITLE, SUMMARY_TITLE,
  OWNER, MEMBER, HEADER, LOG_HEADERS, USERS_HEADERS, TABLE_NAME,
  tableMeta, defaultRows, rowsWithoutTemplate,
  workbook, workbookWithRecentDuplicate
};
