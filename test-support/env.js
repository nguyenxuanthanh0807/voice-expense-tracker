// =====================================================
// TEST ENV — env tối thiểu cho unit test
//
// src/config.js fail-fast nếu thiếu SHEET_GID (để không lặng lẽ ghi vào
// tab production). Unit test không gọi mạng nên dùng gid giả.
// =====================================================
'use strict';

process.env.SPREADSHEET_ID = process.env.SPREADSHEET_ID || 'test-spreadsheet';
process.env.SHEET_GID = process.env.SHEET_GID || '123456789';
