#!/usr/bin/env node
// =====================================================
// CREATE TRIP SHEET — tạo tab du lịch / tab trống
//
// Mặc định CHỈ XEM. Thêm --yes để tạo thật.
// Chỉ THÊM tab mới, không sửa tab cũ.
//
// Ví dụ:
//   npm run create:trip -- --name "ĐÀ LẠT"
//   npm run create:trip -- --name "ĐÀ LẠT" --yes
// =====================================================

require('dotenv').config();
const app = require('../server');
const { buildTemplate, TRAVEL_GOLDEN } = require('../src/sheet-templates');
const { createSheetFromTemplate } = require('../src/sheet-create');
const { normalizeCell } = require('../src/tables');

const YES = process.argv.includes('--yes');

function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1];
  }
  return fallback;
}

const NAME = arg('name', 'ĐÀ LẠT');
const TEMPLATE = arg('template', 'travel');

(async () => {
  const built = buildTemplate(TEMPLATE, NAME);
  if (!built.ok) {
    console.error('❌', built.error);
    process.exit(1);
  }
  const tpl = built.template;
  const sheets = app.getSheetsClient();
  const meta = await app.getSpreadsheetMeta(sheets, { fresh: true });
  const titles = new Set(meta.map(m => normalizeCell(m.title)));

  console.log(`\nMẫu: ${tpl.label}`);
  console.log(`Tab dữ liệu: ${tpl.dataTitle}`);
  if (tpl.summaryTitle) console.log(`Tab tổng kết: ${tpl.summaryTitle}`);

  const clash = [tpl.dataTitle, tpl.summaryTitle]
    .filter(Boolean)
    .filter(t => titles.has(normalizeCell(t)));
  if (clash.length > 0) {
    console.error(`\n❌ Đã tồn tại: ${clash.join(', ')}`);
    process.exit(1);
  }

  if (TEMPLATE === 'travel') {
    const missing = [TRAVEL_GOLDEN.dataTitle, TRAVEL_GOLDEN.summaryTitle]
      .filter(t => !titles.has(normalizeCell(t)));
    if (missing.length > 0) {
      console.error(`\n❌ Thiếu tab mẫu gốc: ${missing.join(', ')}`);
      process.exit(1);
    }
  }

  if (!YES) {
    console.log('\nDry-run: thêm --yes để tạo tab.');
    return;
  }

  const created = await createSheetFromTemplate(sheets, {
    template: TEMPLATE,
    name: NAME
  });

  console.log('\n✅ Đã tạo:');
  console.log(`  ${created.dataTitle} (gid ${created.dataSheetId})`);
  if (created.summaryTitle) {
    console.log(`  ${created.summaryTitle} (gid ${created.summarySheetId})`);
  }
  console.log('\nLink ghi chi tiêu:');
  console.log(`  https://voice-expense-tracker-murex.vercel.app/dashboard?sheetId=${created.dataSheetId}`);
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message);
  process.exit(1);
});
