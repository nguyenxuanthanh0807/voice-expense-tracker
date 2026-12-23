// =====================================================
// UI-CATEGORY — thêm nhóm mới vào dropdown cột "Nhóm" (owner/admin)
// =====================================================
var NEW_CATEGORY_VALUE = '__new_category__';

/** Gắn option "＋ Nhóm mới…" vào 1 select Nhóm (chỉ owner/admin) */
function addNewCategoryOption(sel) {
  if (!sel || !window.CAN_MANAGE_SHEETS) return;
  if (Array.from(sel.options).some(o => o.value === NEW_CATEGORY_VALUE)) return;
  const op = document.createElement('option');
  op.value = NEW_CATEGORY_VALUE;
  op.textContent = '＋ Nhóm mới…';
  sel.appendChild(op);
}

/** Thêm option nhóm mới vào mọi dropdown Nhóm trên trang */
function addCategoryOption(name) {
  if (!name) return;
  const opts = window.CATEGORY_OPTIONS || (window.CATEGORY_OPTIONS = []);
  if (!opts.includes(name)) opts.push(name);
  document.querySelectorAll('.category-select, #pGroup, #editCategory').forEach(sel => {
    if (Array.from(sel.options).some(o => o.value === name)) return;
    const op = document.createElement('option');
    op.value = name;
    op.textContent = name;
    const sentinel = Array.from(sel.options).find(o => o.value === NEW_CATEGORY_VALUE);
    if (sentinel) sel.insertBefore(op, sentinel);
    else sel.appendChild(op);
  });
}

/** Chọn "＋ Nhóm mới…" → hỏi tên, lưu vào Sheet, rồi chọn nhóm đó */
async function promptNewCategory(select) {
  const prev = select.dataset.prev || '';
  const raw = typeof prompt === 'function' ? prompt('Tên nhóm mới:') : '';
  const name = String(raw || '').trim();
  if (!name) { select.value = prev; return; }
  try {
    const f = typeof historyFetch === 'function' ? historyFetch : fetch;
    const res = await f('/api/add-category', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetId: window.CURRENT_SHEET_ID || '',
        tableKey: window.PAGE_TABLE_KEY || window.CURRENT_TABLE_KEY || '',
        category: name
      })
    }, 15000);
    if (typeof handleUnauthorized === 'function' && handleUnauthorized(res)) return;
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Không thêm được nhóm.');
    addCategoryOption(data.category);
    select.value = data.category;
    if (select.classList && select.classList.contains('category-select')) {
      return changeCategory(select);
    }
  } catch (err) {
    select.value = prev;
    if (typeof showToast === 'function') showToast('❌ ' + err.message, 'err');
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.category-select, #pGroup, #editCategory')
      .forEach(addNewCategoryOption);
  });
}
