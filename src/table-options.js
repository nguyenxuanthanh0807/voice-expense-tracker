// =====================================================
// TABLE-OPTIONS — nhãn "Tuần 01" cho select chọn bảng
// Hàm THUẦN: không gọi Google API, không đụng file/mạng.
// Chỉ đọc các bảng do detectTables() trả về.
// =====================================================

const { normalizeCell } = require('./tables');
const { payerColumnOf } = require('./table-totals');
const {
  weekOwner, weekRanges, EMPTY_LABEL_RE, MAX_WEEK: MONTH_WEEKS
} = require('./week-labels');

const WEEK_RE = /tuần\s*0?(\d{1,2})/;
const MAX_WEEK = 53;

/** Số tuần của bảng (1..53), 0 nếu không phải bảng tuần */
function weekOf(table) {
  if (!table) return 0;
  const hay = normalizeCell(`${table.key || ''} ${table.label || ''}`);
  const m = hay.match(WEEK_RE);
  if (!m) return 0;
  const n = Number(m[1]);
  return n >= 1 && n <= MAX_WEEK ? n : 0;
}

/** Tên gốc, bỏ đuôi "(12 dòng)" / "— dòng 5" do detectTables thêm vào */
function rawName(table) {
  return String((table && (table.key || table.label)) || '')
    .replace(/\s*\(\d+\s*dòng\)\s*$/i, '')
    .replace(/\s*—\s*dòng\s*\d+\s*$/i, '')
    .trim();
}

/**
 * Khoảng ngày của tuần theo tháng của tab (vd "14/12-20/12").
 * Tính từ số tuần + tháng nên KHÔNG phụ thuộc ô tiêu đề trong Sheet
 * (tiêu đề cũ có thể còn của tháng trước → gây hiểu nhầm).
 * @param {number} week  1..5
 * @param {{month:number, year:number}|null} month
 */
function weekRangeOf(week, month) {
  if (!(week > 0) || !month || !(month.month >= 1 && month.month <= 12)) return '';
  const year = Number(month.year);
  if (!(year > 1900)) return '';
  const hit = weekRanges(year, month.month, MONTH_WEEKS).find(r => r.week === week);
  return hit ? hit.label : '';
}

/** Khoảng ngày ghi sẵn trong ô tiêu đề (bỏ tiền tố "TUẦN ") — dự phòng khi thiếu tháng */
function headerRangeOf(table) {
  const raw = String(((table && table.columnNames) || [])[0] || '').trim()
    .replace(/^tuần\s+/i, '');
  if (/^\d{1,2}\/\d{1,2}\s*-\s*\d{1,2}\/\d{1,2}$/.test(raw)) return raw;
  return EMPTY_LABEL_RE.test(raw) ? raw : '';
}

/** Bỏ hậu tố _N do nhân bản Table để lại (vd "TỔNG THU CHẠY SHIP_6") */
function cleanLabel(label) {
  return String(label || '').replace(/_\d+(?=\s*(?:\(\d+\s*dòng\))?\s*$)/i, '');
}

/**
 * Nhãn 1 option: "Tuần 03 · 14/12-20/12 · 12 dòng", bảng khác giữ nguyên tên.
 * @param {object} table kết quả detectTables()
 * @param {{month:number, year:number}} [month] tháng của tab (để tính khoảng ngày)
 */
function optionLabel(table, month) {
  const week = weekOf(table);
  if (week > 0) {
    const rows = Number(table.dataRows != null ? table.dataRows : table.rows) || 0;
    const range = weekRangeOf(week, month) || headerRangeOf(table);
    const extra = range ? ` · ${range}` : '';
    return `Tuần ${String(week).padStart(2, '0')}${extra} · ${rows} dòng`;
  }
  return cleanLabel(table && table.label);
}

/**
 * Danh sách option cho select chọn bảng / tuần.
 * @param {Array}  tables     kết quả detectTables()
 * @param {string} currentKey bảng đang xem
 * @param {{month:number, year:number}} [month] tháng của tab (để hiện khoảng ngày)
 * @returns {Array<{key:string,label:string,week:number,rows:number,kind:string,hasPayer:boolean,selected:boolean}>}
 */
function buildTableOptions(tables, currentKey, month) {
  const list = Array.isArray(tables) ? tables : [];
  const key = currentKey == null ? '' : String(currentKey);

  const opts = list.map(t => ({
    key: String(t.key),
    label: optionLabel(t, month),
    week: weekOf(t),
    rows: Number(t.rows) || 0,
    kind: t.kind || '',
    hasPayer: payerColumnOf(t) >= 0,
    selected: String(t.key) === key
  }));

  // Hai bảng cùng tuần (vd TUẦN 04 và TUẦN 04_2) → thêm tên gốc để phân biệt
  const sameWeek = {};
  opts.forEach(o => {
    if (o.week > 0) sameWeek[o.week] = (sameWeek[o.week] || 0) + 1;
  });
  opts.forEach((o, i) => {
    if (o.week > 0 && sameWeek[o.week] > 1) {
      o.label = `${o.label} · ${rawName(list[i])}`;
    }
  });

  // Tuần tăng dần, bảng khác xuống cuối; cùng nhóm thì giữ thứ tự trong sheet
  return opts
    .map((o, i) => ({ o, i }))
    .sort((a, b) => {
      const aw = a.o.week || MAX_WEEK + 1;
      const bw = b.o.week || MAX_WEEK + 1;
      return aw - bw || a.i - b.i;
    })
    .map(x => x.o);
}

/**
 * Chọn bảng để ghi theo tableKey + loại dữ liệu (income / expense).
 * @returns {{table:object}|{error:string}}
 */
function pickTableForSubmit(tables, tableKey, type) {
  const list = Array.isArray(tables) ? tables : [];
  const wantKind = type === 'income' ? 'income' : (type === 'expense' ? 'expense' : '');
  let table = list.find(t => t.key === String(tableKey));
  if (!table && wantKind) table = list.find(t => t.kind === wantKind);
  if (!table) table = list.find(t => t.kind === 'expense') || list[0];
  if (!table) return { error: 'Không tìm thấy bảng nào trong sheet này' };
  if (wantKind && table.kind !== wantKind) {
    const wantLabel = wantKind === 'income' ? 'thu nhập' : 'chi phí';
    return {
      error: `Bảng "${table.label}" không phải bảng ${wantLabel}. Chọn lại bảng rồi ghi.`
    };
  }
  return { table };
}

/**
 * Đang ở bảng tuần → chọn bảng tuần đúng với ngày ghi.
 * Chỉ đổi khi ngày thuộc đúng tháng/năm của tab và bảng đích tồn tại.
 */
function pickWeekTable(tables, table, dateParts, tabMonth) {
  const fromWeek = weekOf(table);
  if (!(fromWeek > 0) || !dateParts) return { table, adjusted: null };
  const owner = weekOwner(dateParts.y, dateParts.m, dateParts.d);
  if (!owner) return { table, adjusted: null };
  const sameMonth = !tabMonth ||
    (owner.month === tabMonth.month && (!tabMonth.year || owner.year === tabMonth.year));
  if (!sameMonth) return { table, adjusted: null };

  const toWeek = owner.week <= MONTH_WEEKS ? owner.week : 0;
  if (!toWeek || toWeek === fromWeek) return { table, adjusted: null };
  const target = (tables || []).find(t => t.kind === 'expense' && weekOf(t) === toWeek);
  return target
    ? { table: target, adjusted: { from: fromWeek, to: toWeek } }
    : { table, adjusted: null };
}

module.exports = {
  WEEK_RE, MAX_WEEK, weekOf, rawName, cleanLabel, optionLabel, weekRangeOf, headerRangeOf,
  buildTableOptions, pickTableForSubmit, pickWeekTable
};
