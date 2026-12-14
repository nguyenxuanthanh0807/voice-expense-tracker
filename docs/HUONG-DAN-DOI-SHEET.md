# 🔗 Đổi Google Sheet (đổi file / đổi tab)

> Qua tháng mới không cần đổi `SHEET_GID` mỗi lần: app tự mở tab
> `THÁNG M-YYYY` của tháng hiện tại. Xem `docs/MONTH-ROLLOVER.md`.

Khi chuyển sang một Google Sheet khác (hoặc đổi tab mặc định), cần sửa **2 nơi**:
biến môi trường trên **Vercel** (app thật) và file **`.env`** (khi chạy ở máy).

---

## 1. Lấy 2 giá trị từ link Sheet

Mở Google Sheet, nhìn thanh địa chỉ:

```
https://docs.google.com/spreadsheets/d/1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0/edit#gid=1194278633
                                       └──────────── SPREADSHEET_ID ────────────┘       └─ SHEET_GID ─┘
```

| Giá trị | Lấy ở đâu | Ý nghĩa |
|---|---|---|
| `SPREADSHEET_ID` | đoạn giữa `/d/` và `/edit` | ID của cả file Sheet |
| `SHEET_GID` | số sau `#gid=` | tab mở mặc định khi vào app |

> Mẹo: bấm vào tab muốn mở mặc định trước, rồi copy `#gid=` trên URL.

---

## 2. Đổi trên Vercel (app đang chạy)

1. Vào https://vercel.com → project **voice-expense-tracker**
2. **Settings** → **Environment Variables**
3. Sửa 2 biến:

   | Name | Value |
   |---|---|
   | `SPREADSHEET_ID` | ID file Sheet mới |
   | `SHEET_GID` | gid tab mặc định |

4. **Save**
5. Vào tab **Deployments** → dấu `...` ở bản mới nhất → **Redeploy**

> ⚠️ Đổi biến môi trường **không** tự deploy lại — bắt buộc Redeploy thì app mới dùng giá trị mới.

---

## 3. Đổi ở máy (chạy `npm start`, `npm run check`…)

Sửa file **`.env`** ở thư mục project:

```env
SPREADSHEET_ID=1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0
SHEET_GID=1194278633
```

`.env` đã nằm trong `.gitignore` nên **không bị đẩy lên GitHub** — cứ sửa thoải mái.

`.env.example` chỉ là file mẫu để tham khảo, không bắt buộc đổi.

---

## 4. ⚠️ Share Sheet mới cho Service Account

Đây là bước dễ quên nhất. Nếu không share, app sẽ báo lỗi `403 / The caller does not have permission`.

1. Mở file `credentials.json`, tìm dòng `"client_email": "...@....iam.gserviceaccount.com"`
   (hoặc chạy `npm run verify`, nó in ra email này)
2. Trong Google Sheet mới → **Share** → dán email đó → chọn **Editor** → **Send**

---

## 5. Kiểm tra sau khi đổi

```bash
npm run verify                     # credentials + quyền truy cập Sheet
npm run check                      # app nhận diện đúng các bảng chưa
npm run format-dates               # đặt cột NGÀY hiện cả ngày + giờ
npm run date-column-text -- --yes  # chỉ chạy nếu cột NGÀY đang là dropdown
```

Nếu `npm run check` liệt kê đúng tên các bảng và "CHÈN VÀO DÒNG" đúng chỗ là xong.

---

## 6. Ghi chú về cột `NGÀY` (ngày + giờ)

App luôn ghi **ngày + giờ** vào cột `NGÀY` (vd `4/12/2026 09:12`), nhưng cách hiển thị
phụ thuộc vào kiểu cột của Google Sheets **Table**:

| Kiểu cột trong Sheet | Hiển thị | Cách xử lý |
|---|---|---|
| `DATE` | chỉ ngày | app tự đổi sang `DATE_TIME` khi ghi; hoặc chạy `npm run format-dates` |
| `DATE_TIME` | `03/12/2026 15:21:00` (có giây — Table quy định) | không cần làm gì |
| `DROPDOWN` | số serial (`46359,64861`) | chạy `npm run date-column-text -- --yes` để đổi sang TEXT |
| `TEXT` | đúng chuỗi `4/12/2026 09:12` | không cần làm gì |

> Google Sheets **Table** tự quy định định dạng cột — đặt number format trực tiếp sẽ bị ghi đè.
> Vì vậy app phải đổi *kiểu cột* (columnType) chứ không chỉ đổi định dạng ô.

---

## 7. Các biến môi trường khác (tham khảo)

| Biến | Bắt buộc | Mô tả |
|---|---|---|
| `SPREADSHEET_ID` | ✅ | ID file Google Sheet |
| `SHEET_GID` | ✅ | gid tab mặc định (mặc định `1194278633`) |
| `GOOGLE_APPLICATION_CREDENTIALS` | local | đường dẫn `credentials.json` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Vercel | dán nguyên nội dung JSON (1 dòng) thay cho file |
| `UNDO_SECRET` | — | khoá ký token Hoàn tác (mặc định lấy theo `SPREADSHEET_ID`) |
| `APP_TIMEZONE` | — | múi giờ khi ghi ngày/giờ (mặc định `Asia/Ho_Chi_Minh`) |
| `PORT` | — | cổng chạy local (mặc định `3000`) |

---

## 8. Chỗ có ID cứng (không ảnh hưởng app)

- `server.js` — `parseInt(process.env.SHEET_GID || '1194278633', 10)`: chỉ là giá trị dự phòng khi thiếu biến môi trường.
- `.github/workflows/ci.yml` — `SPREADSHEET_ID` / `SHEET_GID` trong bước smoke test của CI: chỉ để test, không đụng dữ liệu thật.
