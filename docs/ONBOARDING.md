# Onboarding (ngày đầu tiên)

## 1. Cài đặt (15 phút)

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
```

Điền `.env`:
- `SPREADSHEET_ID`, `SHEET_GID` (tab thật khi chạy local, hoặc tab test)
- `GOOGLE_APPLICATION_CREDENTIALS=./credentials.json` (file Service Account)
- `GOOGLE_CLIENT_ID`, `SESSION_SECRET`, `UNDO_SECRET`, `OWNER_EMAIL`

> Chưa có credentials? Xem `SERVICE-ACCOUNT-SETUP.md`. Không có credentials thì app vẫn
> mở được nhưng **không ghi được** vào Sheet.

## 2. Kiểm tra app đọc được Sheet (5 phút)

```bash
npm test              # unit test (không cần mạng)
npm run check         # đọc Sheet, in bảng nhận diện + dòng app SẼ ghi (không ghi gì)
npm run explain -- --sheet "THÁNG 12"   # giải thích vì sao chọn cột ngày/tiền/ghi chú
npm start             # http://localhost:3000
```

Nếu `npm run check` báo "Không nhận ra bảng nào" → xem `TROUBLESHOOTING.md`.

## 3. Ba bài tập để hiểu code

### Bài 1 — Thêm 1 từ khoá nhận diện cột
Mở `src/tables.js`, tìm `idxOf('tiền chi')`. Thêm từ khoá mới (ví dụ `'tiền trả'`),
rồi chạy `npm run explain` để thấy cột được chọn đúng.

### Bài 2 — Viết 1 test
Mở `test/tables.test.js`, thêm test cho `findRecentDuplicate` với trường hợp
2 khoản cùng nội dung nhưng **khác số tiền** → phải trả `-1`.

```bash
node --test test/tables.test.js
```

### Bài 3 — Chạy E2E trên tab test
```bash
npm run e2e -- --yes
```
Script ghi dữ liệu test vào tab `Bản sao của THÁNG 12`, kiểm tra rồi hoàn tác + dọn sạch.
Đọc output để hiểu 2 bộ test: ghi/hoàn tác (19 case) và công thức (23 case).

## 4. Bản đồ "sửa lỗi X thì mở file nào"

| Việc | File |
|---|---|
| Cột nào được coi là ngày/tiền/ghi chú | `src/tables.js` |
| Cách ghi 1 dòng, chọn dòng trống, chèn dòng | `src/writer.js` |
| Tô màu, định dạng ngày | `src/format.js` |
| Gọi Google API, cache metadata | `src/sheets-client.js` |
| Token hoàn tác | `src/undo.js` |
| Thống kê tháng (chỉ đọc) | `src/stats.js` + `public/js/stats-*.js` |
| Đăng nhập, session, quyền | `src/auth.js` |
| API endpoints | `src/routes/api.js` |
| Trang dashboard | `src/routes/pages.js` |
| Header bảo mật, CSRF | `src/security.js` |
| Ngày giờ VN | `src/time.js` |
| Giọng nói phía server | `src/stt.js` + `public/js/recognition.js` |
| Parse câu nói (client) | `public/js/parser.js` |
| UI, toast, nút | `public/js/ui*.js` + `views/dashboard.ejs` |

## 5. Trước khi commit

```bash
npm test              # phải xanh (gồm cả test route với Sheets giả)
npm run test:coverage # kiểm tra ngưỡng coverage (85% dòng · 70% nhánh · 85% hàm)
npm run check         # dry-run, không ghi
node --check server.js
npm run check:size    # không file nào > 350 dòng
npm run smoke:ui      # UI smoke trên Chrome + Sheets giả (không cần credentials)
```

Checklist đầy đủ trước khi deploy: xem [RELEASE.md](RELEASE.md). CI tự chạy các bước trên khi push/PR vào `staging`/`master`.

## 6. Quy tắc an toàn

- **Không bao giờ** ghi thử vào tab `THÁNG 12` (dữ liệu thật). Dùng tab test.
- **Không xoá dòng** trong Sheet (làm hỏng công thức `#REF!`).
- Sửa xong → deploy **staging** trước, test tay, rồi mới lên production.
- Production chỉ deploy khi có người duyệt.
