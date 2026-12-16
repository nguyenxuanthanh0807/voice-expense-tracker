# Kiến trúc

App ghi thu chi bằng giọng nói vào Google Sheets. Server Node/Express chạy trên Vercel,
trình duyệt lo phần thu âm (Web Speech / MediaRecorder) và hiển thị.

## Sơ đồ thư mục

```
server.js                 # tạo app, middleware, mount routes, start, export helper
api/index.js              # entry cho Vercel (require ../server)
src/
  config.js               # env, hằng số, màu, tên tab hệ thống
  time.js                 # ngày giờ theo giờ VN (KHÔNG dùng new Date() trực tiếp)
  tables.js               # dò bảng trong Sheet + dựng dòng cần ghi (hàm thuần)
  stats.js                # thống kê tháng (hàm thuần, CHỈ ĐỌC)
  sheet-health.js         # kiểm tra cấu trúc tab: đủ bảng tuần, cột tiền/ngày (hàm thuần, CHỈ ĐỌC)
  table-totals.js         # dòng TỔNG + cột "Ai Chi" của bảng lịch sử (hàm thuần)
  sheets-client.js        # Service Account, retry, cache metadata 10s + cache values 10s
  writer.js               # tìm dòng trống, ghi giá trị, copy công thức
  format.js               # tô màu highlight, định dạng ngày
  undo.js                 # token hoàn tác (HMAC, 5 phút)
  users.js                # tab "Người Dùng"
  log.js                  # tab "NHẬT KÝ"
  auth.js                 # session cookie, đăng nhập Google, requireLogin
  stt.js                  # Cloudflare Whisper turbo (language vi) + giới hạn 30 lần/giờ
  retry.js                # retry/backoff cho Google API (an toàn)
  lock.js                 # khoá theo bảng (chống ghi trùng)
  security.js             # header bảo mật, kiểm tra Origin
  rate-limit.js           # giới hạn số lần gọi (in-memory, best-effort)
  routes/
    pages.js              # GET /, GET /dashboard
    auth.js               # /api/auth/*
    api.js                # /api/sheets, /api/tables, /api/submit-expense, /api/undo, /api/history
    payer.js              # /api/set-payer (tích "Ai Chi" ngay trên app)
    stt.js                # /api/transcribe, /api/stt-status
views/                    # EJS (welcome, dashboard, stats) + partials/ (CSS)
public/                   # JS/CSS/PWA (parser, recognition, ui-*, stats-*, sw.js)
shared/                   # module thuần dùng chung server + browser (week.js, format.js)
scripts/                  # công cụ chạy tay (check, audit, E2E)
test/                     # node:test
test-support/             # Sheets giả in-memory + fixtures (test route không cần credentials)
```

## Luồng 1 request

```
Trình duyệt
   │  fetch /api/...
   ▼
server.js  (header bảo mật → authContext → chống CSRF Origin)
   │
   ▼
src/routes/*.js        xử lý HTTP, kiểm tra quyền, trả JSON
   │
   ├── src/sheets-client.js   đọc metadata / values (có cache 10s + retry)
   ├── src/tables.js          hiểu bảng: cột ngày, cột tiền, cột ghi chú
   ├── src/writer.js          ghi: tìm dòng, copy công thức, ghi giá trị
   ├── src/format.js          định dạng ngày + tô màu dòng vừa ghi
   ├── src/undo.js            ký token hoàn tác
   └── src/log.js             ghi NHẬT KÝ
   │
   ▼
Google Sheets API
```

## Quy ước code

1. **1 file = 1 việc**, không file nào quá **350 dòng** (có script kiểm tra).
   Client/views/test có file cũ vượt nằm trong danh sách `DEBT` của
   `scripts/check-file-size.js`: không được phình thêm, tách bớt thì hạ trần.
2. Hàm **thuần** (không gọi mạng) nằm ở `tables.js`, `time.js` → test được không cần credentials.
   Module thuần dùng chung **client + server** (tuần, format số) nằm ở `shared/`.
3. Hàm gọi Google API chỉ nằm trong `sheets-client.js`, `writer.js`, `format.js`, `users.js`, `log.js`.
4. **Refactor ≠ fix**: commit refactor không đổi hành vi; sửa lỗi là commit riêng.
5. Mọi ngày giờ phải đi qua `src/time.js` (giờ VN), không dùng `new Date()` rải rác.

## Cấu hình môi trường

Xem `.env.example`. Trên Vercel, các biến bắt buộc: `SPREADSHEET_ID`, `SHEET_GID`,
`GOOGLE_CLIENT_ID`, `SESSION_SECRET`, `UNDO_SECRET`, `OWNER_EMAIL`,
`GOOGLE_SERVICE_ACCOUNT_JSON`. Thiếu biến bắt buộc → app **từ chối khởi động** (fail-fast).

## Kiểm thử

`npm test` chạy 2 lớp test, đều không cần mạng:

1. **Hàm thuần** (`test/*.test.js`): `tables.js`, `time.js`, `undo.js`, `auth.js`…
2. **Route + middleware thật** (`test/routes-*.test.js`, tách theo domain): dựng app từ
   `server.js` nhưng thay `src/sheets-client` bằng **Sheets giả in-memory**
   (`test-support/fake-sheets.js`). Phần dựng server + helper dùng chung nằm ở
   `test-support/route-harness.js`. Nhờ vậy test được ghi/hoàn tác/chống trùng/CSRF/401
   mà không cần credentials và **không thể chạm Sheet thật** (mọi lời gọi Google API đều
   đi qua client giả).

Cơ chế thay thế: `fake.install()` ghi đè `require.cache` của `src/sheets-client`
**trước khi** `require('../server')`. Env trong test là giá trị giả
(`SPREADSHEET_ID=fake-spreadsheet`, `SHEET_GID=470002712`).

## Tài liệu liên quan

- [FLOWS.md](FLOWS.md) — 3 luồng chính (ghi, hoàn tác, đăng nhập)
- [SHEET-MODEL.md](SHEET-MODEL.md) — cấu trúc Sheet, cột nào app ghi, cột nào công thức
- [ONBOARDING.md](ONBOARDING.md) — cài đặt và bài tập cho người mới
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — lỗi thường gặp → mở file nào
