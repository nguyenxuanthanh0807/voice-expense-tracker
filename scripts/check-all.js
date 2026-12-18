#!/usr/bin/env node
// =====================================================
// CHECK ALL — chạy tất cả kiểm tra chỉ đọc bằng 1 lệnh
//
// Dùng: npm run check:all
// Gồm: check:assets, check:size, health, audit-formulas, audit:data
// =====================================================
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STEPS = [
  { name: 'check:assets', script: 'scripts/check-assets.js' },
  { name: 'check:size', script: 'scripts/check-file-size.js' },
  { name: 'health', script: 'scripts/health.js' },
  { name: 'audit-formulas', script: 'scripts/audit-formulas.js' },
  { name: 'audit:data', script: 'scripts/audit-data.js' }
];

let failed = 0;
for (const step of STEPS) {
  console.log(`\n========== ${step.name} ==========`);
  const r = spawnSync(process.execPath, [path.join(ROOT, step.script)], {
    cwd: ROOT, stdio: 'inherit'
  });
  if (r.status !== 0) {
    failed++;
    console.log(`❌ ${step.name} thất bại (mã ${r.status})`);
  }
}

if (failed) {
  console.log(`\n❌ ${failed}/${STEPS.length} bước kiểm tra thất bại.`);
  process.exit(1);
}
console.log(`\n✅ Tất cả ${STEPS.length} bước kiểm tra đạt.`);
