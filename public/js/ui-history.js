// =====================================================
// UI-HISTORY — bảng lịch sử: thêm dòng, tổng, Ai Chi, Nhóm, hoàn tác
// =====================================================

let undoTimer = null;
/** Gọi API có timeout để nút không bị treo khi mạng chậm */
function historyFetch(url, opts, ms) {
  if (typeof NetFetch !== 'undefined' && NetFetch && NetFetch.fetchWithTimeout) {
    return NetFetch.fetchWithTimeout(url, opts, ms);
  }
  return fetch(url, opts);
}

/**
 * Dòng cần chèn trước trong bảng lịch sử (giữ đúng thứ tự dòng như Sheet).
 * Trả phần tử có data-row lớn hơn `newRow`, hoặc null nếu chèn cuối bảng.
 */
function historyInsertBefore(rows, newRow) {
  const n = Number(newRow) || 0;
  if (!(n > 0)) return null;
  return (rows || []).find(el => {
    const rn = Number(el && el.dataset && el.dataset.row);
    return rn > n;
  }) || null;
}

/** Thêm dòng vừa ghi vào bảng lịch sử, đúng thứ tự dòng như Sheet */
function appendHistoryRow(result) {
  const tbody = document.querySelector('.history-table tbody');
  const cols = window.HISTORY_COLS || [];
  const values = result.readBack || result.values || [];
  if (!tbody || cols.length === 0) return false;

  const payerCol = Number(window.PAYER_COL);
  const categoryCol = Number(window.CATEGORY_COL);
  const amountCol = Number(window.AMOUNT_COL);
  const amount = amountCol >= 0 ? Number(values[amountCol]) || 0 : 0;
  const payer = result.payer === 'anh' ? true
    : result.payer === 'em' ? false
      : values[payerCol] === true;

  const tr = document.createElement('tr');
  tr.dataset.row = String(result.insertedRow || '');
  tr.dataset.amount = String(amount);

  cols.forEach(c => {
    const td = document.createElement('td');
    if (c.i === payerCol) {
      // Giữ đúng "Ai Chi" vừa ghi (Anh/Em); không có thì mặc định Em trả
      td.className = 'payer-cell';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'payer-check';
      cb.dataset.row = String(result.insertedRow || '');
      cb.title = 'Tích: Anh trả — Bỏ tích: Em trả';
      cb.setAttribute('aria-label', 'Anh trả');
      cb.checked = payer;
      cb.onchange = function () { togglePayer(this); };
      td.appendChild(cb);
    } else if (c.i === categoryCol) {
      const cur = String(values[c.i] || '');
      td.className = 'category-cell' + (cur ? '' : ' category-missing');
      const sel = document.createElement('select');
      sel.className = 'category-select';
      sel.dataset.row = String(result.insertedRow || '');
      sel.dataset.prev = cur;
      sel.setAttribute('aria-label', 'Nhóm');
      sel.onchange = function () { changeCategory(this); };
      const blank = document.createElement('option');
      blank.value = '';
      blank.textContent = '—';
      sel.appendChild(blank);
      const opts = window.CATEGORY_OPTIONS || [];
      opts.forEach(o => {
        const op = document.createElement('option');
        op.value = o;
        op.textContent = o;
        sel.appendChild(op);
      });
      if (cur && !opts.includes(cur)) {
        const op = document.createElement('option');
        op.value = cur;
        op.textContent = cur;
        sel.appendChild(op);
      }
      sel.value = cur;
      td.appendChild(sel);
    } else {
      td.textContent = (values[c.i] === undefined || values[c.i] === '') ? '-' : values[c.i];
    }
    tr.appendChild(td);
  });

  const by = document.createElement('td');
  by.className = 'by-cell';
  const u = (typeof window !== 'undefined' && window.CURRENT_USER) || null;
  by.textContent = (u && (u.name || u.email)) || '—';
  tr.appendChild(by);

  const before = historyInsertBefore(Array.from(tbody.children || []), result.insertedRow);
  if (before) tbody.insertBefore(tr, before);
  else tbody.appendChild(tr);
  bumpTotals(amount, payer);
  if (typeof filterHistory === 'function') filterHistory();
  return true;
}

/** Bỏ dấu tiếng Việt + lower để tìm kiếm lịch sử dễ hơn */
function historyFold(s) {
  return String(s == null ? '' : s)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Dòng lịch sử có khớp từ khoá tìm kiếm không */
function historyTextMatches(text, query) {
  const q = historyFold(query).trim();
  if (!q) return true;
  return historyFold(text).includes(q);
}

/** Lọc các dòng trong bảng lịch sử theo ô tìm kiếm */
function filterHistory() {
  if (typeof document === 'undefined') return;
  const input = document.getElementById('historySearch');
  const tbody = document.querySelector('.history-table tbody');
  if (!tbody) return;
  const q = input ? input.value : '';
  Array.from(tbody.children || []).forEach(tr => {
    tr.style.display = historyTextMatches(tr.textContent || '', q) ? '' : 'none';
  });
}

/** "125000" / "125.000" → 125000 */
function parseNumText(s) {
  return Number(String(s == null ? '' : s).replace(/[^\d-]/g, '')) || 0;
}

/** 125000 → "125.000" (dùng module chung /shared/format.js) */
function formatNumText(n) {
  const mf = (typeof window !== 'undefined' && window.MoneyFormat)
    || (typeof require === 'function' ? require('../../shared/format.js') : null);
  if (mf) return mf.formatNumber(n);
  return new Intl.NumberFormat('vi-VN').format(Number(n) || 0);
}

/**
 * Cập nhật dòng TỔNG dưới bảng lịch sử từ số liệu server trả về.
 * @param {{sums:Object<string,number>}} totals
 */
function applyTotals(totals) {
  if (!totals || !totals.sums) return;
  document.querySelectorAll('.history-table tfoot td.total-num').forEach(td => {
    const col = String(td.dataset.col);
    if (Object.prototype.hasOwnProperty.call(totals.sums, col)) {
      td.textContent = formatNumText(totals.sums[col]);
    }
  });
}

/**
 * Cộng/trừ 1 khoản vào dòng TỔNG (dùng khi thêm / hoàn tác 1 dòng).
 * payer = true → Anh trả; false → Em trả.
 */
function bumpTotals(delta, payer) {
  const n = Number(delta) || 0;
  if (!n) return;
  const cols = window.HISTORY_COLS || [];
  const amountCol = Number(window.AMOUNT_COL);
  document.querySelectorAll('.history-table tfoot td.total-num').forEach(td => {
    const col = Number(td.dataset.col);
    const label = (cols.find(c => c.i === col) || {}).label || '';
    const isAnh = /anh trả/i.test(label);
    const isEm = /em trả/i.test(label);
    if (col === amountCol || (payer && isAnh) || (!payer && isEm)) {
      td.textContent = formatNumText(parseNumText(td.textContent) + n);
    }
  });
}

/** Cập nhật ô Chi phí (Anh/Em trả) của 1 dòng khi vừa tích "Ai Chi" */
function applyPayerToRow(rowNo, payer) {
  const tr = document.querySelector(`.history-table tr[data-row="${rowNo}"]`);
  if (!tr) return;
  const amount = Number(tr.dataset.amount) || 0;
  const cols = window.HISTORY_COLS || [];
  cols.forEach((c, idx) => {
    const td = tr.children[idx];
    if (!td) return;
    if (/anh trả/i.test(c.label)) {
      td.textContent = payer ? String(amount) : '0';
    } else if (/em trả/i.test(c.label)) {
      td.textContent = payer ? '0' : String(amount);
    }
  });
}

/**
 * Đổi "Nhóm" của một dòng có sẵn → ghi thẳng vào cột Nhóm trong Sheet.
 */
async function changeCategory(select) {
  const row = Number(select.dataset.row);
  const category = String(select.value || '').trim();
  const prev = String(select.dataset.prev || '');
  if (!row) return;

  select.disabled = true;
  try {
    const res = await historyFetch('/api/set-category', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetId: window.CURRENT_SHEET_ID || '',
        tableKey: window.PAGE_TABLE_KEY || window.CURRENT_TABLE_KEY || '',
        row,
        category
      })
    }, 15000);
    if (handleUnauthorized(res)) return;

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Không lưu được nhóm.');
    }

    select.dataset.prev = category;
    const td = select.closest('td');
    if (td) td.classList.toggle('category-missing', !category);
    showToast(`✅ Dòng ${row}: ${category || 'bỏ nhóm'}`, 'ok');
  } catch (err) {
    select.value = prev;
    showToast('❌ ' + err.message, 'err');
  } finally {
    select.disabled = false;
  }
}

/**
 * Tích / bỏ tích "Ai Chi" ngay trên app → ghi thẳng ô checkbox trong Sheet.
 * Tích = Anh trả, bỏ tích = Em trả.
 */
async function togglePayer(checkbox) {
  const row = Number(checkbox.dataset.row);
  const payer = !!checkbox.checked;
  if (!row) return;

  checkbox.disabled = true;
  try {
    const res = await historyFetch('/api/set-payer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetId: window.CURRENT_SHEET_ID || '',
        tableKey: window.PAGE_TABLE_KEY || window.CURRENT_TABLE_KEY || '',
        row,
        payer
      })
    }, 15000);
    if (handleUnauthorized(res)) return;

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || data.detail || 'Không lưu được "Ai Chi"');
    }

    applyPayerToRow(row, payer);
    applyTotals(data.totals);
    showToast(payer ? '✅ Dòng ' + row + ': Anh trả' : '✅ Dòng ' + row + ': Em trả', 'ok');
  } catch (err) {
    checkbox.checked = !payer;   // trả lại trạng thái cũ
    showToast('❌ ' + err.message, 'err');
  } finally {
    checkbox.disabled = false;
  }
}

/** Hiện thanh Hoàn tác (5 phút) */
function showUndo(result) {
  const bar = document.getElementById('undoBar');
  const text = document.getElementById('undoText');
  const btn = document.getElementById('undoBtn');
  if (!bar || !result.undoToken) return;

  text.textContent = `Đã ghi dòng ${result.insertedRow}`;
  btn.disabled = false;
  btn.textContent = '↩ Hoàn tác';
  bar.dataset.token = result.undoToken;
  bar.classList.add('show');

  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => bar.classList.remove('show'), 5 * 60 * 1000);
}

/** Đóng thanh Hoàn tác (không xoá gì) */
function dismissUndo() {
  const bar = document.getElementById('undoBar');
  if (!bar) return;
  bar.classList.remove('show');
  bar.dataset.token = '';
  clearTimeout(undoTimer);
}

/** Hoàn tác: xoá dòng vừa ghi */
async function undoLast() {
  const bar = document.getElementById('undoBar');
  const btn = document.getElementById('undoBtn');
  const token = bar ? bar.dataset.token : '';
  if (!token) return;

  btn.disabled = true;
  btn.textContent = '⏳ Đang xoá...';

  try {
    const res = await fetch('/api/undo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    if (handleUnauthorized(res)) return;
    const r = await res.json();
    if (!res.ok || !r.success) throw new Error(r.error || r.detail || 'Hoàn tác thất bại');

    const tbody = document.querySelector('.history-table tbody');
    // mode "fill" server trả clearedRow, mode "insert" trả deletedRow
    const rowNo = r.deletedRow || r.clearedRow;
    const tr = rowNo
      ? document.querySelector(`.history-table tr[data-row="${rowNo}"]`)
      : (tbody && tbody.firstElementChild);
    if (tr) {
      const cb = tr.querySelector('.payer-check');
      const payer = cb ? cb.checked : false;
      bumpTotals(-(Number(tr.dataset.amount) || 0), payer);
      tr.remove();
    }

    bar.classList.remove('show');
    bar.dataset.token = '';
    showToast(rowNo ? `↩ Đã hoàn tác — xoá dòng ${rowNo}` : '↩ Đã hoàn tác', 'ok');
  } catch (err) {
    showToast('❌ ' + err.message, 'err');
    btn.disabled = false;
    btn.textContent = '↩ Hoàn tác';
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { historyInsertBefore, historyTextMatches };
}
