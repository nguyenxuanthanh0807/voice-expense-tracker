# 🔐 Cấu hình Service Account (không cần login)

App chạy **không cần đăng nhập Google**. Server tự xác thực bằng **Service Account**
để đọc/ghi Google Sheet. Chỉ cần làm 1 lần duy nhất.

> Không có credentials thì app vẫn mở được, nhưng bấm "Ghi vào Google Sheet" sẽ báo lỗi.

---

## Bước 1 — Tạo project & bật Sheets API

1. Vào https://console.cloud.google.com/
2. Tạo project mới (hoặc chọn project có sẵn)
3. Menu **APIs & Services → Library** → tìm **Google Sheets API** → **Enable**

## Bước 2 — Tạo Service Account

1. Menu **APIs & Services → Credentials**
2. **Create Credentials → Service account**
3. Đặt tên bất kỳ (vd `voice-expense`) → **Create and continue** → **Done**
4. Bấm vào service account vừa tạo → tab **Keys**
5. **Add key → Create new key → JSON → Create**
6. File `.json` tự tải về máy

## Bước 3 — Đưa file vào project

Đổi tên file vừa tải thành `credentials.json` và đặt vào thư mục gốc project
(cùng chỗ với `server.js`).

```
voice-expense-tracker/
├── server.js
├── credentials.json   ← file vừa tải
└── .env
```

`.env` đã trỏ sẵn:

```env
GOOGLE_APPLICATION_CREDENTIALS=./credentials.json
```

> `credentials.json` đã nằm trong `.gitignore` → không bị push lên GitHub.

## Bước 4 — Share Google Sheet cho Service Account ⚠️ QUAN TRỌNG

1. Mở `credentials.json`, tìm dòng `"client_email"`, ví dụ:

   ```
   voice-expense@my-project-123.iam.gserviceaccount.com
   ```

2. Mở Google Sheet của bạn
3. **Chia sẻ (Share)** → dán email trên → chọn **Editor** → **Gửi**

Nếu bỏ qua bước này, API sẽ trả lỗi `403: The caller does not have permission`.

## Bước 5 — Chạy app

```bash
npm start
```

Mở http://localhost:3000 → bấm **Bắt đầu ghi chi phí** → dùng luôn, không login.

Khi khởi động, terminal sẽ in ra email service account để bạn đối chiếu:

```
🔐 Service Account: voice-expense@my-project-123.iam.gserviceaccount.com
   → Nhớ share Google Sheet cho email này (quyền Editor)
```

---

## Kiểm tra nhanh

```bash
node -e "console.log(require('./credentials.json').client_email)"
```

Copy email in ra → share Sheet → xong.

---

## Khi deploy (Vercel / Render / Railway)

Không upload file `credentials.json` lên host. Thay vào đó:

1. Mở file JSON, copy **toàn bộ nội dung**
2. Tạo biến môi trường `GOOGLE_SERVICE_ACCOUNT_JSON` = nội dung JSON đó (1 dòng)
3. Thêm `SPREADSHEET_ID`, `SHEET_GID` như trong `.env.example`
4. Deploy lại

Server tự đọc biến `GOOGLE_SERVICE_ACCOUNT_JSON` trước, không cần file.

---

## Lỗi thường gặp

| Lỗi | Nguyên nhân | Cách sửa |
|---|---|---|
| `Chưa cấu hình Service Account...` | Không tìm thấy `credentials.json` | Đặt file đúng thư mục gốc, đúng tên |
| `403 The caller does not have permission` | Chưa share Sheet cho email service account | Làm Bước 4 |
| `404 Requested entity was not found` | Sai `SPREADSHEET_ID` | Copy lại ID từ URL Sheet |
| `Không tìm thấy bảng "chi phí (em trả)"` | Sheet không có dòng header đúng | Kiểm tra tiêu đề cột trong Sheet |
| `invalid_grant: Invalid JWT` | Đồng hồ máy sai / key bị thu hồi | Tạo key mới, kiểm tra giờ hệ thống |
