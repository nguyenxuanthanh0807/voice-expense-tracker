#!/usr/bin/env node
// =====================================================
// CHECK FILE SIZE — chặn file quá dài (dễ đọc, dễ sửa)
// Chạy: npm run check:size
// =====================================================

const fs = require('fs');
const path = require('path');

const MAX_LINES = 350;
const ROOT = path.join(__dirname, '..');

const targets = [
  'server.js',
  ...fs.readdirSync(path.join(ROOT, 'src'))
    .filter(f => f.endsWith('.js'))
    .map(f => path.join('src', f)),
  ...fs.readdirSync(path.join(ROOT, 'src', 'routes'))
    .filter(f => f.endsWith('.js'))
    .map(f => path.join('src', 'routes', f))
];

let bad = 0;
const rows = [];
for (const rel of targets) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) continue;
  const n = fs.readFileSync(file, 'utf8').split('\n').length;
  rows.push({ rel, n });
  if (n > MAX_LINES) bad++;
}

rows.sort((a, b) => b.n - a.n);
for (const r of rows) {
  const mark = r.n > MAX_LINES ? '❌' : '✅';
  console.log(`${mark} ${String(r.n).padStart(4)} dòng  ${r.rel}`);
}

console.log(`\nGiới hạn: ${MAX_LINES} dòng/file · ${bad === 0 ? 'tất cả đạt' : bad + ' file vượt giới hạn'}`);
process.exit(bad ? 1 : 0);
