#!/usr/bin/env node
// =====================================================
// CHECK FILE SIZE — chặn file quá dài (dễ đọc, dễ sửa)
// Chạy: npm run check:size
//
// Server/src/scripts: tối đa 350 dòng.
// Client/views/test: cũng 350 dòng, nhưng các file đã vượt từ trước
// nằm trong DEBT — chỉ được GIẢM hoặc giữ nguyên, không được tăng;
// tách bớt thì hạ số trong DEBT (hoặc xoá hẳn khi về ≤ 350).
// =====================================================

const fs = require('fs');
const path = require('path');

const MAX_LINES = 350;
const ROOT = path.join(__dirname, '..');

// Nợ kỹ thuật: file đã vượt 350 dòng trước khi áp luật cho client/views/test.
const DEBT = {
  'public/js/parser.js': 501,
  'public/js/recognition.js': 501,
  'test-support/fake-sheets.js': 462,
  'test/tables.test.js': 444
};

function list(dir, ext) {
  return fs.readdirSync(path.join(ROOT, dir))
    .filter(f => f.endsWith(ext))
    .map(f => path.join(dir, f));
}

const targets = [
  'server.js',
  ...list('src', '.js'),
  ...list(path.join('src', 'routes'), '.js'),
  ...list('scripts', '.js'),
  ...list('shared', '.js'),
  ...list(path.join('public', 'js'), '.js'),
  ...list('views', '.ejs'),
  ...list('test', '.js'),
  ...list('test-support', '.js')
].map(rel => rel.split(path.sep).join('/'));

let bad = 0;
const rows = [];
for (const rel of targets) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) continue;
  const n = fs.readFileSync(file, 'utf8').split('\n').length;
  const debt = DEBT[rel];
  let status = 'ok';
  if (debt != null) {
    if (n > debt) { status = 'grow'; bad++; }
    else if (n < debt) status = 'debt-down';
    else status = 'debt';
  } else if (n > MAX_LINES) {
    status = 'over';
    bad++;
  }
  rows.push({ rel, n, debt, status });
}

rows.sort((a, b) => b.n - a.n);
for (const r of rows) {
  let mark = '✅';
  let note = '';
  if (r.status === 'grow') {
    mark = '❌';
    note = ` (vượt nợ ${r.debt} dòng — phải tách bớt)`;
  } else if (r.status === 'over') {
    mark = '❌';
    note = ` (vượt giới hạn ${MAX_LINES} dòng)`;
  } else if (r.status === 'debt') {
    mark = '🧾';
    note = ` (nợ cũ, trần ${r.debt})`;
  } else if (r.status === 'debt-down') {
    mark = '📉';
    note = ` (đã giảm từ ${r.debt} → hạ trần trong DEBT)`;
  }
  console.log(`${mark} ${String(r.n).padStart(4)} dòng  ${r.rel}${note}`);
}

console.log(`\nGiới hạn: ${MAX_LINES} dòng/file · ${bad === 0 ? 'tất cả đạt' : bad + ' file vượt giới hạn'}`);
process.exit(bad ? 1 : 0);
