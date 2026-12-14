#!/usr/bin/env node
// =====================================================
// E2E ALL — chạy lần lượt 2 bộ test (có nghỉ giữa 2 bộ để không dồn quota)
// Chạy: npm run e2e
// =====================================================

const path = require('path');
const { spawnSync } = require('child_process');

const scripts = ['e2e-write.js', 'e2e-formulas.js'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  let failed = 0;
  const passArgs = process.argv.filter(a => a.startsWith('--gid='));
  for (let i = 0; i < scripts.length; i++) {
    const file = path.join(__dirname, scripts[i]);
    console.log(`\n▶ ${scripts[i]}\n`);
    const r = spawnSync(process.execPath, [file, '--yes', ...passArgs], { stdio: 'inherit' });
    if (r.status !== 0) failed++;
    if (i < scripts.length - 1) {
      console.log('\n… nghỉ 5 giây tránh dồn quota Google API …');
      await sleep(5000);
    }
  }
  process.exit(failed ? 1 : 0);
})();
