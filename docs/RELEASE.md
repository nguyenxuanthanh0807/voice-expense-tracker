# Checklist phát hành

Quy trình ngắn, lặp lại mỗi lần sửa code / deploy. Mục tiêu: **không chạm nhầm Sheet thật** và không đưa lỗi lên production.

## 1. Trước khi commit

```bash
npm test                 # unit + route với Sheets giả, không cần mạng
npm run check:size       # không file nào vượt 350 dòng (hoặc trần DEBT)
node --check server.js
```

- CI (`.github/workflows/ci.yml`) tự chạy `node --check`, `check:size`, `test:coverage` khi push/PR vào `staging` hoặc `master`.
- Ngưỡng coverage tối thiểu: **85% dòng · 70% nhánh · 85% hàm**. Khi thêm code mới, bổ sung test tương ứng; không hạ ngưỡng.
- Gặp lỗi thật trên Sheet: viết **1 test fail trước** (theo `/fix`), rồi mới sửa.

## 2. Trước khi deploy staging

Chỉ đọc / chỉ dùng tab test:

```bash
npm run health                       # cấu trúc các tab dữ liệu
npm run audit-formulas               # rà công thức, ô lỗi, tham chiếu lạ
npm run check -- --sheet "THÁNG 12"  # dry-run: bảng nhận diện + dòng sẽ ghi
```

Nếu có sửa dữ liệu/công thức trên tab thật:

```bash
npm run backup:tab -- --sheet "THÁNG 12" --yes   # backup tab + JSON vào backups/
```

Kiểm tra E2E trên tab `Bản sao của THÁNG 12` (không dùng `THÁNG 12`):

```bash
npm run e2e -- --yes
```

## 3. UI smoke trên staging (Playwright MCP)

Trước tiên chạy smoke tự động trên server local + Sheets giả (không cần credentials, không chạm Sheet thật):

```bash
npm run smoke:ui
```

Script mở Chrome thật, kiểm tra trang chủ → dashboard → nhập câu nói → ghi 1 khoản vào Sheets giả → `/stats`. CI cũng chạy bước này trên Node 22.

Sau đó kiểm tra tay trên URL staging (nhánh `staging`), dùng tab `Bản sao của THÁNG 12`:

- [ ] Đăng nhập Google, vào `/dashboard`.
- [ ] Ghi 1 khoản chi mới → thấy dòng mới + tô vàng, lịch sử cập nhật.
- [ ] Ghi lại cùng nội dung + số tiền trong 2 phút → hiện cảnh báo 409, xác nhận `force` mới ghi.
- [ ] Chọn tab tháng lệch ngày → hiện cảnh báo lệch tháng, xác nhận mới ghi.
- [ ] Hoàn tác khoản vừa ghi → ô giá trị trống, công thức còn nguyên, không mất dòng.
- [ ] Tích / bỏ tích “Ai Chi” ở lịch sử → dòng TỔNG đổi theo, chỉ ô H thay đổi.
- [ ] Vào `/stats`: số liệu tháng, biểu đồ, gợi ý hiện đúng; tab chỉ đọc bị chặn.
- [ ] Ghi âm giọng nói (nếu test được mic) hoặc nhập tay → “Sẽ ghi vào: …” đúng bảng.

Ghi lại ảnh/log lỗi nếu có; lỗi runtime xem bằng Vercel MCP (`get_runtime_errors`, `get_runtime_logs`).

## 4. Deploy

1. Push `staging` → Vercel Preview; test lại mục 3.
2. Production **chỉ khi được yêu cầu rõ ràng**: `git push origin staging:master`.
3. Sau deploy production: kiểm tra `/api/health`, đăng nhập thử, rồi tag `vX.Y.Z` và push tag.

## 5. Quy tắc an toàn (nhắc lại)

- Không ghi thử / xoá dòng trên tab thật `THÁNG 12`.
- Không xoá dòng trong Sheet — chỉ xoá giá trị ô.
- Không ghi vào tab chỉ đọc (`TỔNG KẾT`, biểu mẫu…).
- Mọi test tự động dùng Sheets giả (`test-support/fake-sheets.js`); E2E chỉ dùng tab `Bản sao`.
