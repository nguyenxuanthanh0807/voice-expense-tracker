#!/usr/bin/env node
// =====================================================
// BACKUP TAB — sao lưu 1 tab trước khi sửa dữ liệu/công thức
//
// Tạo 2 lớp:
//   1) JSON cục bộ: giá trị + công thức + metadata (backups/)
//   2) Duplicate tab trong Google Sheets, tên bắt đầu "TỔNG KẾT BACKUP ..."
//      (app coi là tab chỉ đọc, tránh ghi nhầm)
//
// Xem trước:  npm run backup:tab -- --sheet "THÁNG 12"
// Thực hiện:  npm run backup:tab -- --sheet "THÁNG 12" --yes
// Không dump JSON: thêm --no-json
// =====================================================

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const {
  SPREADSHEET_ID
} = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, invalidateMetaCache
} = require('../src/sheets-client');
const { getTodayVN, getTimeWithSecondsVN, getTimestampVN } = require('../src/time');
const { normalizeCell } = require('../src/tables');

const APPLY = process.argv.includes('--yes');
const NO_JSON = process.argv.includes('--no-json');

function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1].replace(/^"|"$/g, '');
  }
  return fallback;
}

function quoteTitle(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

function safeFileName(title) {
  return String(title)
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 80);
}

function stampForName() {
  const [d, m, y] = getTodayVN().split('/');
  const time = getTimeWithSecondsVN().slice(0, 5).replace(':', '');
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}-${time}`;
}

function nextBackupTitle(meta, sourceTitle) {
  const safeSource = String(sourceTitle).replace(/[\[\]*?\/\\:']/g, '-');
  const base = `TỔNG KẾT BACKUP ${safeSource} ${stampForName()}`.slice(0, 95);
  const used = new Set(meta.map(m => normalizeCell(m.title)));
  let title = base;
  let n = 2;
  while (used.has(normalizeCell(title))) {
    title = `${base} (${n})`.slice(0, 100);
    n++;
  }
  return title;
}

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });

  const wanted = arg('sheet', '');
  const pinnedGid = Number(process.env.SHEET_GID) || 0;
  const source = wanted
    ? meta.find(m => normalizeCell(m.title) === normalizeCell(wanted))
    : meta.find(m => m.sheetId === pinnedGid);

  if (!source) {
    console.error(`\n❌ Không tìm thấy tab "${wanted || pinnedGid}". Các tab hiện có:`);
    meta.forEach(m => console.error(`   - ${m.title} (gid ${m.sheetId})`));
    process.exit(1);
  }

  const backupTitle = arg('name', '') || nextBackupTitle(meta, source.title);
  const range = `${quoteTitle(source.title)}!A1:AZ`;
  const jsonPath = path.join(__dirname, '..', 'backups',
    `${safeFileName(source.title)}-${stampForName()}.json`);

  console.log(`\nNguồn    : ${source.title} (gid ${source.sheetId})`);
  console.log(`Backup   : ${backupTitle}`);
  console.log(`JSON     : ${path.relative(path.join(__dirname, '..'), jsonPath)}`);
  console.log(`Table    : ${(source.tables || []).length}`);

  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để tạo bản sao tab + file JSON.');
    console.log('KHÔNG có dữ liệu nào bị ghi.\n');
    return;
  }

  // 1) Snapshot JSON (đọc trước, an toàn)
  let values = [];
  let formulas = [];
  try {
    const [v, f] = await Promise.all([
      sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID, range
      }),
      sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID, range, valueRenderOption: 'FORMULA'
      })
    ]);
    values = v.data.values || [];
    formulas = f.data.values || [];
  } catch (e) {
    console.error('\n❌ Không đọc được dữ liệu để backup:', e.message);
    process.exit(1);
  }

  if (!NO_JSON) {
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, JSON.stringify({
      createdAt: getTimestampVN(),
      spreadsheetId: SPREADSHEET_ID,
      source: {
        title: source.title,
        sheetId: source.sheetId,
        rowCount: source.rowCount,
        tables: source.tables || []
      },
      values,
      formulas
    }, null, 2), 'utf8');
  }

  // 2) Duplicate tab (backup thật trong Google Sheets)
  let backupId = null;
  try {
    const res = await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [{
          duplicateSheet: {
            sourceSheetId: source.sheetId,
            insertSheetIndex: (source.index || 0) + 1,
            newSheetName: backupTitle
          }
        }]
      }
    });
    backupId = res.data.replies?.[0]?.duplicateSheet?.properties?.sheetId || null;
    invalidateMetaCache();
  } catch (e) {
    console.error('\n❌ Tạo tab backup thất bại:', e.message);
    console.error(NO_JSON ? '' : `   JSON vẫn đã lưu: ${jsonPath}`);
    process.exit(1);
  }

  // 3) Ẩn tab backup cho gọn workbook (vẫn mở lại được trong menu tab ẩn)
  let hidden = false;
  if (backupId != null) {
    try {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{
            updateSheetProperties: {
              properties: { sheetId: backupId, hidden: true },
              fields: 'hidden'
            }
          }]
        }
      });
      invalidateMetaCache();
      hidden = true;
    } catch (e) {
      console.error('   ⚠️ Không ẩn được tab backup:', e.message);
    }
  }

  console.log(`\n✅ Đã backup.`);
  console.log(`   Tab: ${backupTitle} (gid ${backupId})${hidden ? ' — đã ẩn' : ''}`);
  console.log(`   JSON: ${NO_JSON ? '(bỏ qua)' : jsonPath}`);
  console.log('   Tab backup bắt đầu bằng "TỔNG KẾT" nên app coi là chỉ đọc.\n');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
