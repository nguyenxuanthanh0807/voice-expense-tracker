#!/usr/bin/env node
// =====================================================
// KIỂM TRA credentials.json — chạy sau khi đặt file vào project
// Dùng: npm run verify
// =====================================================

require('dotenv').config();
const path = require('path');
const fs = require('fs');
const { getSheetsClient, listSheets, resolveSheetTitle } = require(path.join(__dirname, '..', 'server.js'));

const FILE = process.env.GOOGLE_APPLICATION_CREDENTIALS || './credentials.json';
const abs = path.isAbsolute(FILE) ? FILE : path.join(__dirname, '..', FILE);

console.log('🔍 Đang kiểm tra cấu hình...\n');

// 1) .env
if (!process.env.SPREADSHEET_ID) {
  console.error('❌ Thiếu SPREADSHEET_ID trong .env');
  process.exit(1);
}
console.log('✅ SPREADSHEET_ID :', process.env.SPREADSHEET_ID);

// 2) File credentials
if (!fs.existsSync(abs)) {
  console.error(`\n❌ Không tìm thấy file: ${abs}`);
  console.error('   → Tải JSON key của Service Account, đổi tên thành credentials.json,');
  console.error('     đặt vào thư mục gốc project (cùng chỗ với server.js).');
  console.error('   → Hướng dẫn: SERVICE-ACCOUNT-SETUP.md');
  process.exit(1);
}

let creds;
try {
  creds = JSON.parse(fs.readFileSync(abs, 'utf8'));
} catch (e) {
  console.error(`\n❌ File ${abs} không phải JSON hợp lệ: ${e.message}`);
  process.exit(1);
}

if (creds.type !== 'service_account') {
  console.error(`\n❌ File này là "${creds.type || 'không rõ'}", không phải service_account.`);
  console.error('   → Phải tạo key cho Service Account, không phải OAuth Client ID.');
  process.exit(1);
}

console.log('✅ File credentials:', abs);
console.log('   client_email   :', creds.client_email);
console.log('   project_id     :', creds.project_id);

// 3) Gọi thử Google Sheets API
(async () => {
  try {
    const sheets = getSheetsClient();
    const list = await listSheets(sheets);
    console.log('\n✅ Kết nối Google Sheets API thành công!');
    console.log('   Các tab trong doc:');
    for (const s of list) {
      console.log(`   • ${s.title}  (gid ${s.sheetId})`);
    }
    const title = await resolveSheetTitle(sheets, process.env.SHEET_GID);
    console.log(`\n✅ Đọc được sheet mặc định: "${title}"`);
    console.log('\n🎉 Sẵn sàng. Chạy `npm start` và ghi thử.\n');
  } catch (err) {
    console.error('\n❌ Kết nối thất bại:', err.message);
    if (/403|permission/i.test(err.message)) {
      console.error('\n👉 Chưa share Google Sheet cho service account.');
      console.error(`   Mở Sheet → Share → thêm email: ${creds.client_email} (quyền Editor)`);
    } else if (/404|not found/i.test(err.message)) {
      console.error('\n👉 Sai SPREADSHEET_ID, hoặc doc không tồn tại.');
    } else if (/invalid_grant|JWT/i.test(err.message)) {
      console.error('\n👉 Key bị thu hồi hoặc đồng hồ máy sai. Tạo key mới thử lại.');
    }
    process.exit(1);
  }
})();
