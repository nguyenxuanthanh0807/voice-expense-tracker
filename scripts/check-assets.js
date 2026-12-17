#!/usr/bin/env node
// =====================================================
// CHECK ASSETS — đối chiếu ?v= trong views/*.ejs với PRECACHE trong sw.js
//
// Mục đích: tránh lỗi cache JS cũ sau deploy (trang thống kê trống / biểu đồ
// không hiện) do quên tăng version khi sửa file.
//
// Chạy: npm run check:assets
// =====================================================
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ASSET_PREFIXES = ['/js/', '/shared/', '/vendor/', '/icons/', '/manifest.webmanifest'];
const STATIC_EXT_RE = /\.(js|css|png|svg|ico|webmanifest)(?:\?|$)/;

function extractPrecache(swText) {
  const m = /const\s+PRECACHE\s*=\s*\[([\s\S]*?)\];/.exec(String(swText || ''));
  if (!m) return null;
  const out = [];
  const re = /['"]([^'"]+)['"]/g;
  let x;
  while ((x = re.exec(m[1])) !== null) out.push(x[1]);
  return out;
}

function extractRefs(viewText) {
  const out = [];
  const text = String(viewText || '');
  const re = /(?:src|href)=["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const url = m[1];
    if (!url.startsWith('/') || url.startsWith('//')) continue;
    if (!ASSET_PREFIXES.some(p => url === p || url.startsWith(p))) continue;
    if (!STATIC_EXT_RE.test(url)) continue;
    out.push(url);
  }
  return out;
}

function fileForUrl(root, url) {
  const clean = String(url).split('?')[0];
  if (clean.startsWith('/shared/')) return path.join(root, 'shared', clean.slice('/shared/'.length));
  if (clean.startsWith('/js/') || clean.startsWith('/vendor/') ||
      clean.startsWith('/icons/') || clean === '/manifest.webmanifest') {
    return path.join(root, 'public', clean.replace(/^\//, ''));
  }
  return null;
}

function analyzeAssets({ swText, views, fileExists }) {
  const errors = [];
  const precache = extractPrecache(swText);
  if (!precache) {
    errors.push('Không tìm thấy mảng PRECACHE trong public/sw.js');
    return { ok: false, errors, precache: [], refs: [] };
  }

  const preSet = new Set();
  for (const p of precache) {
    if (preSet.has(p)) errors.push(`PRECACHE bị trùng: ${p}`);
    preSet.add(p);
  }

  // Mọi file trong PRECACHE phải tồn tại trên đĩa
  for (const p of precache) {
    const f = fileForUrl(ROOT, p);
    if (f && !fileExists(f)) errors.push(`PRECACHE trỏ tới file không tồn tại: ${p}`);
  }

  // Mọi asset views tham chiếu phải có trong PRECACHE với đúng ?v=
  const refs = [];
  for (const [name, content] of Object.entries(views || {})) {
    for (const url of extractRefs(content)) {
      refs.push({ view: name, url });
      const f = fileForUrl(ROOT, url);
      if (f && !fileExists(f)) {
        errors.push(`${name}: asset không tồn tại: ${url}`);
      }
      if (!preSet.has(url)) {
        const base = url.split('?')[0];
        const wrongVer = precache.find(p => p.split('?')[0] === base);
        errors.push(wrongVer
          ? `${name}: lệch version "${url}" (PRECACHE có "${wrongVer}")`
          : `${name}: thiếu trong PRECACHE: ${url}`);
      }
    }
  }

  return { ok: errors.length === 0, errors, precache, refs };
}

function listJsFiles(root) {
  const out = [];
  for (const dir of [path.join(root, 'public', 'js'), path.join(root, 'shared')]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.js')) continue;
      const rel = path.relative(root, path.join(dir, f)).split(path.sep).join('/');
      out.push(rel);
    }
  }
  return out;
}

function checkAssets(root = ROOT) {
  const swPath = path.join(root, 'public', 'sw.js');
  const swText = fs.readFileSync(swPath, 'utf8');
  const viewsDir = path.join(root, 'views');
  const views = {};
  for (const f of fs.readdirSync(viewsDir)) {
    if (f.endsWith('.ejs')) views[f] = fs.readFileSync(path.join(viewsDir, f), 'utf8');
  }
  const res = analyzeAssets({
    swText,
    views,
    fileExists: p => !!p && fs.existsSync(p)
  });

  // Bắt file JS mới thêm mà quên đưa vào PRECACHE
  const preBases = new Set((extractPrecache(swText) || []).map(p => p.split('?')[0]));
  for (const rel of listJsFiles(root)) {
    const url = rel.startsWith('shared/') ? '/' + rel : '/' + rel.replace(/^public\//, '');
    if (!preBases.has(url)) {
      res.errors.push(`File JS chưa có trong PRECACHE: ${url}`);
    }
  }
  res.ok = res.errors.length === 0;
  return res;
}

if (require.main === module) {
  const res = checkAssets(ROOT);
  if (res.ok) {
    console.log(`✅ Asset khớp: ${res.refs.length} tham chiếu views · ${res.precache.length} mục PRECACHE`);
  } else {
    for (const e of res.errors) console.log('❌ ' + e);
    console.log(`\n${res.errors.length} lỗi asset — sửa ?v= trong views/*.ejs hoặc PRECACHE trong public/sw.js`);
    process.exit(1);
  }
}

module.exports = { extractPrecache, extractRefs, analyzeAssets, checkAssets };
