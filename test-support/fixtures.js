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

const INCOME_HEADER = [
  'Tháng', 'Thu nhập (thực tế)', 'Thu nhập (dự kiến)', 'Chênh lệch',
  'Tiền quỹ sau mỗi tuần', 'Trạng thái', 'Ghi chú'
];

const TABLE_NAME = 'TỔNG CHI TUẦN 04_2';
const INCOME_TABLE_NAME = 'TỔNG THU CHẠY SHIP';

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

/** Metadata bảng thu nhập (TỔNG THU CHẠY SHIP) */
function incomeTableMeta(startRowIndex, endRowIndex) {
  return {
    name: INCOME_TABLE_NAME,
    tableId: 'tbl-thu-01',
    range: {
      startRowIndex, endRowIndex,
      startColumnIndex: 0, endColumnIndex: INCOME_HEADER.length
    },
    columnProperties: INCOME_HEADER.map((columnName, columnIndex) => ({
      columnIndex,
      columnName,
      columnType: columnIndex >= 1 && columnIndex <= 4 ? 'DOUBLE' : 'TEXT'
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

/**
 * Workbook có CẢ bảng chi phí + bảng thu nhập (TỔNG THU CHẠY SHIP).
 * Bảng thu có 2 dòng: 21-22/11 (654.321) và 6/12 (750.000) → tổng 1.404.321.
 * Dùng để test mục tiêu "Để dành": phải lấy tổng CẢ bảng, không lọc theo ngày.
 */
function workbookWithIncome() {
  const rows = [
    ['TIỀN CHI'],
    [],
    HEADER.slice(),
    ['04/12/2026 15:34', '', 20000, '', 'Em', 'Xăng', 20000, false],
    ['TỔNG', '=SUM(B4:B4)', '=SUM(C4:C4)', '', '', '', '', ''],
    [],
    [INCOME_TABLE_NAME],
    INCOME_HEADER.slice(),
    ['21-22/11', 654321, 600000, 54321, 654321, '', ''],
    ['6/12/2026 18:34', 750000, 600000, 150000, 1404321, '', '']
  ];

  return [
    {
      sheetId: TEST_GID,
      title: TEST_TITLE,
      rows,
      tables: [tableMeta(5), incomeTableMeta(7, 10)],
      protectedRanges: []
    },
    {
      sheetId: USERS_GID,
      title: USERS_TITLE,
      rows: [
        USERS_HEADERS.slice(),
        [OWNER, 'Admin', 'owner', 'hoạt động', ''],
        [MEMBER, 'Em', 'editor', 'hoạt động', '']
      ]
    },
    {
      sheetId: LOG_GID,
      title: LOG_TITLE,
      rows: [LOG_HEADERS.slice()]
    }
  ];
}

/** Workbook có sẵn 1 khoản vừa ghi (cùng nội dung + số tiền) để test chống trùng */
function workbookWithRecentDuplicate(note, amount, dateTime) {
  const rows = defaultRows();
  rows[3] = [dateTime, '', amount, '', 'Em', note, amount, false];
  return workbook({ rows });
}

const TRAVEL_GOLDEN_DATA_TITLE = 'DU LỊCH ĐÀ LẠT';
const TRAVEL_GOLDEN_SUMMARY_TITLE = 'TỔNG KẾT ĐÀ LẠT';
const TRAVEL_GOLDEN_DATA_GID = 1226073559;
const TRAVEL_GOLDEN_SUMMARY_GID = 1528538788;

/** 2 tab gốc ĐÀ LẠT rút gọn: đủ nhãn ô nhập + khối kế hoạch + công thức trỏ tab dữ liệu */
function travelTemplateSheets() {
  const summaryRows = [];
  const put = (rowNo, col, value) => {
    while (summaryRows.length < rowNo) summaryRows.push([]);
    while (summaryRows[rowNo - 1].length <= col) summaryRows[rowNo - 1].push('');
    summaryRows[rowNo - 1][col] = value;
  };
  put(1, 0, 'TỔNG KẾT CHUYẾN ĐI');
  put(3, 0, 'Chuyến đi'); put(3, 1, 'ĐÀ LẠT'); put(3, 3, 'CHI TIÊU'); put(3, 7, 'KẾ HOẠCH CHI TIẾT');
  put(4, 0, 'Từ ngày'); put(4, 1, 46380); put(4, 3, 'Ngân sách dự kiến'); put(4, 4, 6500000);
  put(4, 7, 'Chọn Nhóm từ danh sách; cột Dự kiến tự cộng vào bảng THEO NHÓM ở trên.');
  put(5, 0, 'Đến ngày'); put(5, 1, 46383);
  put(5, 3, 'Đã chi'); put(5, 4, `=SUM('${TRAVEL_GOLDEN_DATA_TITLE}'!C2:C)`);
  ['Ngày', 'Giờ', 'Hoạt động', 'Địa điểm', 'Nhóm', 'Dự kiến', 'Ai trả', 'Ghi chú']
    .forEach((h, i) => put(5, 7 + i, h));
  put(6, 3, 'Còn lại (quỹ - đã chi)'); put(6, 4, '=B11-E5');
  put(6, 7, 46380); put(6, 8, 0.5833333333); put(6, 9, 'Lên xe');
  put(6, 10, 'Phong Phú'); put(6, 11, 'Di chuyển'); put(6, 12, 750000); put(6, 14, 'chiều đi');
  put(7, 0, 'QUỸ CHUYẾN ĐI');
  put(7, 3, 'Còn so ngân sách'); put(7, 4, '=IF(E4>0;E4-E5;"")');
  put(7, 7, 46381); put(7, 8, 0.375); put(7, 9, 'Đi ăn'); put(7, 11, 'Ăn uống'); put(7, 12, 150000);
  put(8, 0, 'Anh góp'); put(8, 1, 3500000);
  put(8, 3, '% đã dùng'); put(8, 4, '=IF(B11>0;E5/B11;IF(E4>0;E5/E4;0))');
  put(9, 0, 'Em góp'); put(9, 1, 3000000);
  put(10, 0, 'Quỹ góp'); put(10, 1, 0);
  put(11, 0, 'Tổng quỹ'); put(11, 1, '=B8+B9+B10');
  put(12, 0, 'THEO NHÓM');
  ['Nhóm', 'Dự kiến', 'Thực tế', 'Chênh lệch', 'Kiểm tra']
    .forEach((h, i) => put(13, i, h));
  put(14, 0, 'Ăn uống');
  put(14, 1, '=SUMIF($L$6:$L$35;A14;$M$6:$M$35)');
  put(14, 2, `=SUMIF('${TRAVEL_GOLDEN_DATA_TITLE}'!E:E;A14;'${TRAVEL_GOLDEN_DATA_TITLE}'!C:C)`);
  put(14, 3, '=B14-C14');
  put(21, 0, 'Tổng cộng'); put(21, 1, '=SUM(B14:B20)'); put(21, 2, '=E5');
  put(21, 3, '=B21-C21');
  put(21, 4, `=IF(SUM(C14:C20)<>E5;"⚠ "&COUNTIFS('${TRAVEL_GOLDEN_DATA_TITLE}'!E2:E;"";'${TRAVEL_GOLDEN_DATA_TITLE}'!C2:C;">0")&" khoản chưa phân nhóm ("&TEXT(E5-SUM(C14:C20);"#,##0")&")";IF(B21<>E4;IF(B21>E4;"⚠ Dự kiến vượt "&TEXT(B21-E4;"#,##0");"⚠ Dự kiến còn "&TEXT(E4-B21;"#,##0"));"✓ Khớp"))`);
  put(24, 0, 'Anh'); put(24, 2, `=SUMIF('${TRAVEL_GOLDEN_DATA_TITLE}'!D:D;TRUE;'${TRAVEL_GOLDEN_DATA_TITLE}'!C:C)`);
  put(25, 0, 'Em'); put(25, 2, `=SUMPRODUCT(('${TRAVEL_GOLDEN_DATA_TITLE}'!D2:D<>TRUE)*'${TRAVEL_GOLDEN_DATA_TITLE}'!C2:C)`);
  put(26, 0, 'Tổng Anh + Em'); put(26, 2, '=SUM(C24:C25)');
  put(27, 0, 'Ghi chú'); put(27, 1, 'Tích "Ai chi" nếu Anh trả; bỏ trống = Em trả.');
  put(30, 0, 'CHƯA PHÂN NHÓM');
  put(31, 0, 'Ngày'); put(31, 1, 'Nội dung'); put(31, 2, 'Số tiền');
  put(36, 7, 'Tổng plan'); put(36, 12, '=SUM($M$6:$M$35)');
  put(61, 0, `=IFERROR(QUERY('${TRAVEL_GOLDEN_DATA_TITLE}'!A2:F; "select A, B, C where E is null and C > 0"; 0);"")`);

  return [
    {
      sheetId: TRAVEL_GOLDEN_DATA_GID,
      title: TRAVEL_GOLDEN_DATA_TITLE,
      rows: [
        ['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'],
        ['11/12/2026', 'Vé xe', 1500000, true, 'Di chuyển', '']
      ]
    },
    {
      sheetId: TRAVEL_GOLDEN_SUMMARY_GID,
      title: TRAVEL_GOLDEN_SUMMARY_TITLE,
      rows: summaryRows
    }
  ];
}

function workbookWithTravelTemplate() {
  return workbook().concat(travelTemplateSheets());
}

module.exports = {
  TEST_GID, USERS_GID, LOG_GID, SUMMARY_GID,
  TEST_TITLE, USERS_TITLE, LOG_TITLE, SUMMARY_TITLE,
  OWNER, MEMBER, HEADER, LOG_HEADERS, USERS_HEADERS, TABLE_NAME,
  INCOME_HEADER, INCOME_TABLE_NAME,
  TRAVEL_GOLDEN_DATA_TITLE, TRAVEL_GOLDEN_SUMMARY_TITLE,
  TRAVEL_GOLDEN_DATA_GID, TRAVEL_GOLDEN_SUMMARY_GID,
  tableMeta, incomeTableMeta, defaultRows, rowsWithoutTemplate,
  workbook, workbookWithIncome, workbookWithRecentDuplicate,
  travelTemplateSheets, workbookWithTravelTemplate
};
