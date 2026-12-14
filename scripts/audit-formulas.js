#!/usr/bin/env node
// =====================================================
// Rà soát CÔNG THỨC trong Sheet (CHỈ ĐỌC, không ghi gì)
//
// Kiểm tra:
//   1) Ô nào đang lỗi (#REF!, #VALUE!, #DIV/0!, #NAME?, #N/A…)
//   2) Công thức "trỏ xuống dòng dưới" — dấu hiệu kéo công thức lệch 1 dòng
//   3) Đếm số công thức mỗi tab
//
// Chạy: npm run audit-formulas
// =====================================================

require('dotenv').config();
const path = require('path');
const {
  getSheetsClient, getSpreadsheetMeta, colLetter, normalizeCell
} = require(path.join(__dirname, '..', 'server.js'));
const { visibleSheets } = require(path.join(__dirname, '..', 'src', 'sheet-meta'));

const ERR_RE = /^#(REF|VALUE|DIV\/0|NAME|N\/A|NUM|NULL)/;
// Tham chiếu 1 ô (không phải tên hàm, không phải phần của tên bảng)
const REF_RE = /(^|[^A-Za-z0-9_$])(\$?)([A-Z]{1,2})(\$?)(\d{1,5})(?![0-9A-Za-z_])/g;

/** Các tham chiếu trong công thức trỏ xuống dòng dưới ô chứa nó? */
function forwardRefs(formula, row1) {
  if (formula.includes(':')) return [];      // có dải ô (SUM(A1:A5)) → bỏ qua
  if (formula.includes('[')) return [];      // structured reference của Table
  const out = [];
  let m;
  REF_RE.lastIndex = 0;
  while ((m = REF_RE.exec(formula)) !== null) {
    const refRow = Number(m[5]);
    if (refRow > row1) out.push(`${m[3]}${m[5]}`);
  }
  return out;
}

const arg = name => {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1].replace(/^"|"$/g, '') : '';
};

(async () => {
  const sheets = getSheetsClient();
  const SID = process.env.SPREADSHEET_ID;
  let meta = await getSpreadsheetMeta(sheets);

  const wantSheet = String(arg('sheet')).trim().toLowerCase();
  const wantGid = Number(arg('gid')) || 0;
  if (wantSheet || wantGid) {
    meta = meta.filter(sh => wantGid ? sh.sheetId === wantGid
      : normalizeCell(sh.title) === normalizeCell(wantSheet));
    if (meta.length === 0) {
      console.error('\n❌ Không tìm thấy tab cần rà công thức.\n');
      process.exit(1);
    }
  } else {
    // Không chỉ định tab → bỏ tab đang ẩn trong Google Sheets (app cũng bỏ)
    meta = visibleSheets(meta);
  }

  let totalFormulas = 0;
  let totalErrors = 0;
  let totalSuspicious = 0;

  for (const sh of meta) {
    // Tab backup do `npm run backup:tab` tạo — bỏ qua để không nhân đôi cảnh báo.
    if (normalizeCell(sh.title).startsWith('tổng kết backup')) continue;
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SID,
      range: `'${sh.title}'!A1:K`,
      valueRenderOption: 'FORMULA'
    });
    const rows = res.data.values || [];
    const errors = [];
    const suspicious = [];
    let formulas = 0;

    rows.forEach((row, i) => {
      const row1 = i + 1;
      (row || []).forEach((c, j) => {
        const s = String(c == null ? '' : c);
        const addr = `${colLetter(j + 1)}${row1}`;
        if (ERR_RE.test(s)) errors.push(`${addr}=${s}`);
        if (!s.startsWith('=')) return;
        formulas++;
        const fwd = forwardRefs(s, row1);
        if (fwd.length) suspicious.push(`${addr}: ${s.slice(0, 70)} (trỏ ${fwd.join(',')})`);
      });
    });

    totalFormulas += formulas;
    totalErrors += errors.length;
    totalSuspicious += suspicious.length;

    if (formulas === 0 && errors.length === 0) continue;
    console.log(`\n▶ ${sh.title}: ${formulas} công thức, ${errors.length} ô lỗi`);
    errors.slice(0, 10).forEach(e => console.log('   ❌ ' + e));
    suspicious.slice(0, 10).forEach(e => console.log('   ⚠️  ' + e));
    if (suspicious.length > 10) console.log(`   … và ${suspicious.length - 10} chỗ nữa`);
  }

  console.log(`\nTổng: ${totalFormulas} công thức · ${totalErrors} ô lỗi · ${totalSuspicious} công thức trỏ xuống`);
  if (totalErrors === 0 && totalSuspicious === 0) console.log('✅ Công thức sạch.\n');
  else console.log('ℹ️  Xem các dòng ❌ / ⚠️ ở trên.\n');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
