// =====================================================
// UI-CATEGORY — thêm nhóm mới vào dropdown cột "Nhóm" (owner/admin)
// =====================================================
var NEW_CATEGORY_VALUE = '__new_category__';

/** Bỏ dấu + lower để so khớp từ khoá nhóm */
function foldGroupText(v) {
  return String(v == null ? '' : v)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().trim();
}

// Từ khoá gợi ý Nhóm cho sổ du lịch (đã bỏ dấu)
const GROUP_RULES = [
  { cat: 'Ăn uống', words: ['an uong', 'do an', 'an sang', 'an trua', 'an toi', 'tien an', 'com', 'pho', 'bun', 'mi cay', 'banh mi', 'banh tieu', 'hu tieu', 'ca phe', 'cafe', 'coffee', 'tra sua', 'nuoc uong', 'nha hang', 'quan an', 'an vat', 'buffet', 'lau', 'nuong', 'hai san', 'sinh to'] },
  { cat: 'Thuê xe', words: ['thue xe', 'thue may', 'thue o to', 'thue xe may'] },
  { cat: 'Di chuyển', words: ['di chuyen', 'xang', 'do xang', 'gui xe', 'sua xe', 'taxi', 'grab', 'xe bus', 'xe buyt', 've xe', 'may bay', 'tau', 'thuyen', 'phi san bay', 'di lai', 'xe may', 'o to', 'phuong tien'] },
  { cat: 'Lưu trú', words: ['luu tru', 'khach san', 'homestay', 'nha nghi', 'resort', 'tien phong', 'tien nha', 'tien tro', 'hostel', 'villa', 'phong nghi'] },
  { cat: 'Vé & tour', words: ['ve tour', 've tham quan', 've vao cong', 'tham quan', 'tour', 'du lich', 'cong vien', 'khu du lich', 'ca nhac', 'show'] },
  { cat: 'Mua sắm', words: ['mua sam', 'quan ao', 'ao quan', 'mua ao', 'giay dep', 'do luu niem', 'sieu thi', 'mall', 'uniqlo', 'shop', 'qua luu niem', 'di cho'] },
  { cat: 'Y tế', words: ['y te', 'thuoc', 'benh vien', 'phong kham', 'kham benh', 'nha thuoc', 'tiem', 'vaccine'] }
];

function phraseRe(phrase) {
  const esc = String(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|\\s)' + esc + '(?=$|\\s)', 'i');
}

/** Gợi ý Nhóm từ nội dung câu nói; chỉ trả nhóm có trong danh sách options */
function suggestGroup(text, options) {
  const hay = foldGroupText(text).replace(/[^a-z0-9&\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!hay) return '';
  const opts = (Array.isArray(options) ? options : [])
    .filter(o => typeof o === 'string' && o.trim());
  for (const o of opts) {
    const f = foldGroupText(o);
    if (f && phraseRe(f).test(hay)) return o;
  }
  for (const rule of GROUP_RULES) {
    if (!rule._re) rule._re = new RegExp(
      '(?:^|\\s)(?:' + rule.words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?=$|\\s)',
      'i'
    );
    if (!rule._re.test(hay)) continue;
    const want = foldGroupText(rule.cat);
    const hit = opts.find(o => foldGroupText(o) === want);
    if (hit) return hit;
  }
  return '';
}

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

if (typeof window !== 'undefined') window.suggestGroup = suggestGroup;
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { suggestGroup, foldGroupText, GROUP_RULES };
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.category-select, #pGroup, #editCategory')
      .forEach(addNewCategoryOption);
  });
}
