// =====================================================
// SHEET-TEMPLATES — mẫu tab mới (du lịch / trống)
// Hàm THUẦN: chỉ dựng tiêu đề, công thức, không gọi Google API.
// =====================================================

const { planBlock, planSumFormula } = require('./sheet-plan');

const TRAVEL_CATEGORIES = [
  'Ăn uống', 'Di chuyển', 'Lưu trú', 'Vé & tour',
  'Mua sắm', 'Y tế', 'Khác'
];

const DATA_HEADERS = {
  travel: ['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'],
  blank: ['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Chi tiết']
};

const TEMPLATES = [
  { key: 'travel', label: 'Du lịch', description: 'Tab chi tiêu + tab tổng kết chuyến đi.' },
  { key: 'blank', label: 'Trống', description: 'Tab chi tiêu cơ bản, không có tổng kết.' }
];

const INVALID_TITLE_RE = /[\[\]\*\?\/\\:']/;
const RESERVED_RE = /^(tong ket|muc tieu|nhat ky|nguoi dung|cau tra loi bieu mau)/i;

/** Bỏ dấu tiếng Việt để so khớp tên */
function foldVN(v) {
  return String(v == null ? '' : v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/** Chuẩn hoá tên tab: trim, gộp khoảng trắng */
function cleanName(raw) {
  return String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ');
}

/** Kiểm tra tên do người dùng nhập (chưa ghép tiền tố) */
function validateName(raw) {
  const name = cleanName(raw);
  if (!name) return { ok: false, error: 'Nhập tên sổ/chuyến đi.' };
  if (name.length > 40) return { ok: false, error: 'Tên tối đa 40 ký tự.' };
  if (INVALID_TITLE_RE.test(name)) {
    return { ok: false, error: 'Tên không được chứa [ ] * ? / \\ : \' .' };
  }
  if (!/^[\p{L}\p{N} .,_\-()]+$/u.test(name)) {
    return { ok: false, error: 'Tên chỉ gồm chữ, số, khoảng trắng và .,_-().' };
  }
  if (RESERVED_RE.test(foldVN(name))) {
    return { ok: false, error: 'Tên này trùng tab hệ thống, chọn tên khác.' };
  }
  return { ok: true, name };
}

/** Bọc tên tab trong dấu nháy đơn cho công thức A1 */
function quoteTitle(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

/**
 * Đảo dấu công thức "Chênh lệch" cũ (=C12-B12, tức Thực tế - Dự kiến)
 * sang chiều mới =B12-C12 (Dự kiến - Thực tế).
 * Trả về null nếu công thức không đúng dạng (để không ghi bừa).
 */
function flipDiffFormula(formula) {
  const f = String(formula == null ? '' : formula).trim();
  const hit = f.match(/^=\s*C(\d+)\s*-\s*B(\d+)\s*$/i);
  if (!hit || hit[1] !== hit[2]) return null;
  return `=B${hit[1]}-C${hit[1]}`;
}

/** Dựng tab tổng kết du lịch (A:E), công thức trỏ về tab dữ liệu */
function travelSummary(name, dataTitle) {
  const q = quoteTitle(dataTitle);
  const rows = [];
  const push = (...cells) => {
    while (cells.length < 5) cells.push('');
    rows.push(cells);
    return rows.length;
  };
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

  push('TỔNG KẾT CHUYẾN ĐI');
  push('');
  push('Chuyến đi', name);
  push('Từ ngày');
  push('Đến ngày');
  push('');
  push('QUỸ CHUYẾN ĐI');
  push('Anh góp', 0);
  push('Em góp', 0);
  push('Tổng quỹ', '=B8+B9');
  push('');
  push('CHI TIÊU');
  push('Ngân sách dự kiến', 0);
  push('Đã chi', `=SUM(${q}!C2:C)`);
  push('Còn lại (quỹ - đã chi)', '=B10-B14');
  push('Còn so ngân sách', '=IF(B13>0;B13-B14;"")');
  push('% đã dùng', '=IF(B10>0;B14/B10;IF(B13>0;B14/B13;0))');
  push('THEO NHÓM');
  push('Nhóm', 'Dự kiến', 'Thực tế', 'Chênh lệch', 'Kiểm tra');
  const catStart = rows.length + 1;
  const catRows = [];
  for (const cat of TRAVEL_CATEGORIES) {
    const r = rows.length + 1;
    catRows.push(r);
    // Dự kiến điền sau: cần biết vị trí khối KẾ HOẠCH CHI TIẾT ở phía dưới
    push(cat, 0, `=SUMIF(${q}!E:E;A${r};${q}!C:C)`, `=B${r}-C${r}`);
  }
  const catEnd = rows.length;
  const catTotal = rows.length + 1;
  push('Tổng cộng',
    `=SUM(B${catStart}:B${catEnd})`,
    '=B14',
    `=B${catTotal}-C${catTotal}`,
    `=IF(SUM(C${catStart}:C${catEnd})<>B14;"⚠ "&COUNTIFS(${q}!E2:E;"";${q}!C2:C;">0")&" khoản chưa phân nhóm ("&TEXT(B14-SUM(C${catStart}:C${catEnd});"#,##0")&")";IF(B${catTotal}<>B13;IF(B${catTotal}>B13;"⚠ Dự kiến vượt "&TEXT(B${catTotal}-B13;"#,##0");"⚠ Dự kiến còn "&TEXT(B13-B${catTotal};"#,##0"));"✓ Khớp"))`);

  push('THEO NGƯỜI');
  const payerStart = rows.length + 1;
  push('Anh', '', `=SUMIF(${q}!D:D;TRUE;${q}!C:C)`);
  push('Em', '', `=SUMPRODUCT((${q}!D2:D<>TRUE)*${q}!C2:C)`);
  const payerEnd = rows.length;
  const payerTotal = rows.length + 1;
  push('Tổng Anh + Em', '', `=SUM(C${payerStart}:C${payerEnd})`, '',
    `=IF(C${payerTotal}=B14;"✓ Khớp";"⚠ Lệch "&TEXT(B14-C${payerTotal};"#,##0"))`);

  push('Ghi chú', 'Tích "Ai chi" nếu Anh trả; bỏ trống = Em trả.');

  // KẾ HOẠCH CHI TIẾT (A:H) đặt TRƯỚC khối CHƯA PHÂN NHÓM, vì QUERY ở đó
  // tự tràn xuống dưới — để plan ở dưới sẽ bị đè.
  push(''); // dòng trống ngăn cách
  const plan = planBlock({
    titleRow: rows.length + 1,
    catTotalRow: catTotal
  });
  rows.push(...plan.rows.map(r => r.slice()));
  // Giờ mới biết vị trí plan → điền "Dự kiến" của bảng THEO NHÓM
  catRows.forEach(r => { rows[r - 1][1] = planSumFormula(plan, r); });

  const unassignedTitle = rows.length + 2;
  push('');
  push('CHƯA PHÂN NHÓM');
  const unassignedHeader = rows.length + 1;
  push('Ngày', 'Nội dung', 'Số tiền');
  const unassignedStart = rows.length + 1;
  const unassignedFormula = `=IFERROR(QUERY(${q}!A2:F; "select A, B, C where E is null and C > 0"; 0);"")`;

  return {
    rows,
    titleRow: 1,
    tripRow: 3,
    fromRow: 4,
    toRow: 5,
    fundStartRow: 7,
    inputRows: [4, 5, 8, 9, 13, ...range(catStart, catEnd)],
    percentRow: 17,
    sectionRows: [7, 12, 18, 28, plan.titleRow, unassignedTitle],
    headerRow: 19,
    totalRows: [catTotal, payerTotal],
    plan,
    categoryStart: catStart,
    categoryEnd: catEnd,
    payerStart,
    payerEnd,
    noteRow: 32,
    unassignedTitleRow: unassignedTitle,
    unassignedHeaderRow: unassignedHeader,
    unassignedStartRow: unassignedStart,
    unassignedFormula
  };
}

/** Mẫu du lịch: tab dữ liệu + tab tổng kết */
function travelTemplate(name) {
  const dataTitle = `DU LỊCH ${name}`.trim();
  const summaryTitle = `TỔNG KẾT ${name}`.trim();
  return {
    key: 'travel',
    label: 'Du lịch',
    name,
    dataTitle,
    summaryTitle,
    dataHeaders: DATA_HEADERS.travel.slice(),
    categories: TRAVEL_CATEGORIES.slice(),
    summary: travelSummary(name, dataTitle)
  };
}

/** Mẫu trống: chỉ tab dữ liệu cơ bản */
function blankTemplate(name) {
  return {
    key: 'blank',
    label: 'Trống',
    name,
    dataTitle: name,
    summaryTitle: null,
    dataHeaders: DATA_HEADERS.blank.slice(),
    categories: [],
    summary: null
  };
}

/** Dựng template theo key; trả về lỗi rõ ràng nếu tên sai */
function buildTemplate(key, rawName) {
  const checked = validateName(rawName);
  if (!checked.ok) return checked;

  if (key === 'travel') {
    const tpl = travelTemplate(checked.name);
    if (tpl.dataTitle.length > 90 || tpl.summaryTitle.length > 90) {
      return { ok: false, error: 'Tên quá dài cho tab Google Sheets.' };
    }
    return { ok: true, template: tpl };
  }
  if (key === 'blank') {
    if (RESERVED_RE.test(foldVN(checked.name))) {
      return { ok: false, error: 'Tên này trùng tab hệ thống, chọn tên khác.' };
    }
    return { ok: true, template: blankTemplate(checked.name) };
  }
  return { ok: false, error: 'Mẫu sổ không hợp lệ.' };
}

module.exports = {
  TEMPLATES, TRAVEL_CATEGORIES, DATA_HEADERS,
  cleanName, validateName, buildTemplate,
  travelTemplate, blankTemplate, quoteTitle,
  foldVN, flipDiffFormula
};
