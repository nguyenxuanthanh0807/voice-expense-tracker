// =====================================================
// ENTRY-EDIT — kiểm tra & dựng thay đổi khi sửa 1 khoản gần đây (hàm thuần)
// Chỉ cho sửa các cột app được ghi (ngày, nội dung, tiền chi, ai chi, nhóm);
// KHÔNG đụng cột công thức, không thêm/xoá dòng.
// =====================================================
'use strict';

const { normalizeCell, parseMoneyCell, parseVNTime } = require('./tables');
const { withTime } = require('./time');

const DEFAULT_EDIT_WINDOW_MIN = 30;

function editWindowMs(env = process.env) {
  const n = Number(env && env.EDIT_WINDOW_MIN);
  const min = Number.isFinite(n) && n > 0 ? n : DEFAULT_EDIT_WINDOW_MIN;
  return min * 60 * 1000;
}

function isWithinEditWindow(rowDate, nowMs, windowMs) {
  const t = parseVNTime(rowDate);
  if (t == null) return false;
  const win = windowMs == null ? DEFAULT_EDIT_WINDOW_MIN * 60 * 1000 : Number(windowMs);
  return Math.abs(Number(nowMs) - t) <= win;
}

/**
 * Owner/admin được sửa mọi dòng (giống nút xoá nội dung dòng);
 * member/editor chỉ sửa trong cửa sổ thời gian. Không đăng nhập (auth tắt) = toàn quyền.
 */
function canEditRow(user, rowDate, nowMs, windowMs) {
  if (!user) return true;
  const role = String(user.role || '').toLowerCase();
  if (role === 'owner' || role === 'admin') return true;
  return isWithinEditWindow(rowDate, nowMs, windowMs);
}

/** So 2 chuỗi ngày: cùng mốc thời gian (hoặc cùng chữ nếu không parse được) */
function sameDate(a, b) {
  const ta = parseVNTime(a);
  const tb = parseVNTime(b);
  if (ta != null && tb != null) return ta === tb;
  return normalizeCell(a) === normalizeCell(b);
}

/**
 * @param {object} table metadata bảng
 * @param {Array} row dòng hiện tại (0-based cột)
 * @param {object} input { date, note, amount, payer, category }
 * @returns {{ok:boolean, error?:string, changes?:Array<{col:number,value:any,old:any}>}}
 */
function buildEditChanges(table, row, input) {
  if (!table || !Array.isArray(row)) {
    return { ok: false, error: 'Không tìm thấy dòng để sửa.' };
  }
  const inp = input || {};
  const dateVal = String(inp.date == null ? '' : inp.date).trim();
  if (!dateVal) return { ok: false, error: 'Ngày không được để trống.' };
  if (!/^\d{1,2}\/\d{1,2}(\/\d{2,4})?(\s+\d{1,2}:\d{2}(:\d{2})?)?$/.test(dateVal)) {
    return { ok: false, error: 'Ngày không hợp lệ — dùng dạng 4/12/2026 hoặc 4/12/2026 15:34.' };
  }
  const amount = Number(inp.amount);
  if (!Number.isFinite(amount) || amount < 0) {
    return { ok: false, error: 'Số tiền không hợp lệ.' };
  }
  const noteVal = String(inp.note == null ? '' : inp.note).trim();
  if (!amount && !noteVal) {
    return { ok: false, error: 'Cần số tiền hoặc nội dung.' };
  }

  const changes = [];
  const add = (col, value, old) => {
    if (col == null || col < 0) return;
    changes.push({ col, value, old });
  };

  if (table.dateCol >= 0) {
    const newDate = withTime(dateVal);
    if (!sameDate(row[table.dateCol], newDate)) add(table.dateCol, newDate, row[table.dateCol]);
  }
  if (table.noteCol >= 0) {
    if (normalizeCell(row[table.noteCol]) !== normalizeCell(noteVal)) {
      add(table.noteCol, noteVal, row[table.noteCol]);
    }
  }
  if (table.amountCol >= 0) {
    const cur = parseMoneyCell(row[table.amountCol]);
    const curNum = Number.isFinite(cur) ? cur : 0;
    if (Math.abs(curNum - amount) >= 0.5) add(table.amountCol, amount, row[table.amountCol]);
  }
  if (table.payerCol >= 0) {
    const wantAnh = String(inp.payer || '').toLowerCase() === 'anh';
    const curAnh = row[table.payerCol] === true ||
      /^true$/i.test(String(row[table.payerCol] == null ? '' : row[table.payerCol]).trim());
    if (curAnh !== wantAnh) add(table.payerCol, wantAnh, row[table.payerCol]);
  }
  if (table.categoryCol >= 0) {
    const cat = String(inp.category == null ? '' : inp.category).trim();
    if (normalizeCell(row[table.categoryCol]) !== normalizeCell(cat)) {
      add(table.categoryCol, cat, row[table.categoryCol]);
    }
  }
  return { ok: true, changes };
}

module.exports = {
  DEFAULT_EDIT_WINDOW_MIN, editWindowMs, isWithinEditWindow, canEditRow,
  sameDate, buildEditChanges
};
