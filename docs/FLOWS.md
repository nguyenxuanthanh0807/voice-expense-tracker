# Các luồng chính

## 1. Ghi 1 khoản chi

```
Người dùng bấm "Ghi vào Google Sheet"
   │ POST /api/submit-expense { date, note, amount, sheetId, tableKey }
   ▼
src/routes/api.js
   ├─ kiểm tra dữ liệu (E_MISSING_DATA)
   ├─ rate limit: 20 lần/phút/người (in-memory, best-effort)
   ├─ lấy metadata + toàn bộ values của tab
   ├─ chặn tab hệ thống (isSystemSheet)
   ├─ dò bảng (detectTables) → chọn bảng theo tableKey / bảng chi phí đầu tiên
   ├─ chống ghi trùng: cùng nội dung + số tiền trong 2 phút → 409
   │     (client hỏi xác nhận; đồng ý thì gửi lại với force: true)
   ├─ buildRowValues() → mảng giá trị theo cột của bảng
   └─ withLock(`gid|tableKey`)  ← 2 request cùng bảng chạy tuần tự
        ▼
     src/writer.js → insertRowInTable()
        ├─ tìm dòng trống đầu tiên (dòng đã kéo sẵn công thức)
        ├─ ĐỌC LẠI dòng đích ngay trước khi ghi:
        │    • ô nào có dữ liệu → bỏ qua dòng đó
        │    • ô nào có công thức → KHÔNG ghi đè
        ├─ không có dòng trống → chèn dòng mới trên dòng tổng
        │    + copy công thức/giá trị từ dòng trên (trừ cột checkbox "Ai Chi")
        ├─ ghi từng ô có giá trị (values.batchUpdate)
        ├─ copy công thức còn thiếu (fill mode)
        ├─ đổi cột ngày DATE → DATE_TIME nếu cần (ensureDateTimeColumn)
        ├─ định dạng ngày cho đúng dòng mới (formatDateColumn onlyRow)
        └─ bỏ highlight dòng cũ + tô vàng dòng mới (1 batchUpdate)
   ▼
đọc lại đúng phạm vi bảng (readBack) → kiểm chứng dữ liệu ghi khớp
    (lệch → warnings, không ký token hoàn tác) → ký token hoàn tác →
    ghi NHẬT KÝ (lỗi → warnings, vẫn 200) → trả JSON { success, warnings[] }
```

**Điểm dễ sai:**
- `backgroundColor: {}` = **đen**, phải dùng `NO_FILL_COLOR` (trắng).
- Cột tiền trùng cột ngày (bảng "TIỀN CHI CỦA ANH" ở tab thật) → `buildTable` phải tránh.
- Copy checkbox "Ai Chi" sang dòng mới → dòng mới bị tự phân loại Anh/Em.
- Ghi đè ô công thức → tổng/số dư sai.

## 2. Hoàn tác (5 phút)

```
POST /api/undo { token }
   ▼
src/routes/api.js
   ├─ verifyUndo(token): chữ ký HMAC + hạn 5 phút
   ├─ tìm tab theo gid trong token
   ├─ so vân tay dòng (rowFingerprint) → dòng đã đổi thì từ chối (409)
   ├─ mode "fill": xoá các ô app đã ghi + trả nền trắng
   └─ mode "insert": xoá GIÁ TRỊ dòng vừa chèn (GIỮ dòng — xoá dòng sẽ làm #REF!)
   ▼
ghi NHẬT KÝ → trả { clearedRow }
```

**Điểm dễ sai:** không dùng `deleteDimension` để hoàn tác — luôn xoá giá trị ô.
UI đọc `clearedRow` (và vẫn chấp nhận `deletedRow` của bản cũ).

## 3. Đăng nhập Google

```
Người dùng bấm nút Google (GSI) → nhận credential (ID token)
   │ POST /api/auth/google { credential }
   ▼
src/routes/auth.js
   ├─ rate limit: 20 lần/15 phút/IP (in-memory, best-effort)
   ├─ verifyGoogleCredential()  → kiểm tra chữ ký + email đã xác minh
   ├─ getUsers() → findUser()
   │    • email trong OWNER_EMAIL → luôn có quyền owner
   │    • ngược lại phải có trong tab "Người Dùng" và không "tạm dừng"
   └─ setSessionCookie() → cookie HMAC 30 ngày
```

Mỗi request sau đó: `src/auth.js → authContext` đọc cookie, **đọc lại tab Người Dùng**
(cache 60 giây) để tài khoản bị "tạm dừng" mất quyền ngay.

**Điểm dễ sai:** CSP (`src/security.js`) phải cho phép `accounts.google.com` + `*.gstatic.com`,
nếu không nút đăng nhập Google sẽ không hiện.

## 4. Nhận diện giọng nói (server)

```
Trình duyệt ghi âm (MediaRecorder) → POST /api/transcribe (audio)
   ▼
src/routes/stt.js → src/stt.js
   ├─ thiếu CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN → 501
   │     (client tự fallback Web Speech của trình duyệt)
   ├─ giới hạn 30 lần/giờ/người — BEST-EFFORT theo từng instance
   │     (Map in-memory, tối đa MAX_TRACKED_USERS email; Vercel nhiều instance
   │      nên giới hạn thật vẫn là quota của Cloudflare)
   └─ gọi Cloudflare Workers AI — Whisper large-v3-turbo, ÉP `language=vi`
        (timeout 12s, vad_filter, initial_prompt tiếng Việt) → trả { transcript }
```

Client (`recognition-server.js`): lỗi mạng/chậm (tạm thời) → báo bấm mic thử lại,
vẫn dùng server STT; lỗi hết hạn mức/cố định → lần sau tự chuyển Web Speech
(nếu trình duyệt hỗ trợ) hoặc gõ tay.

## 5. Thống kê tháng (CHỈ ĐỌC)

```
GET /stats (trang)  →  GET /api/stats?sheetId&tableKey&month=YYYY-MM
   ▼
src/routes/api.js
   ├─ đọc metadata + values của tab (readAllValues)
   ├─ detectTables → chọn bảng (tableKey / bảng chi phí đầu tiên)
   └─ src/stats.js summarizeMonth(rows, table, month)   ← hàm thuần
        ├─ lọc dòng có ngày đúng tháng
        ├─ tổng / số khoản / trung bình / lớn nhất
        ├─ theo ngày (byDay), theo tuần (byWeek)
        │    (bảng TỔNG CHI TUẦN 0X giữ đúng tuần trong tên bảng;
        │     bảng khác mới chia tuần lịch 1–7, 8–14…)  
        ├─ top 5 nội dung (topNotes)
        └─ tách Anh/Em theo checkbox "Ai Chi" (byPayer)
   ▼
views/stats.ejs + public/js/stats-*.js + Chart.js tự host (/vendor/chart.umd.min.js)
```

**Không ghi gì vào Sheet.** Test route khẳng định `valueWrites` và `batchUpdate`
đều rỗng sau khi gọi `/api/stats`.

## 6. Dòng TỔNG + tích "Ai Chi" trên dashboard

```
Dashboard (/dashboard) — server render bảng "Lịch sử gần đây"
   ├─ src/table-totals.js summarizeTable(rows, table)   ← hàm THUẦN, chỉ đọc
   │    ├─ cộng các cột tiền: Chi phí (Anh/Em trả), Tiền chi, Thu nhập (thực tế)…
   │    │     (bỏ dự kiến / chênh lệch / tiền ứng / còn lại / cột ngày)
   │    └─ tách Anh/Em theo checkbox "Ai Chi" (H): TRUE = Anh, FALSE/trống = Em
   └─ cột "Ai Chi" render thành checkbox ngay trong bảng

Người dùng tích / bỏ tích 1 dòng
   │ POST /api/set-payer { sheetId, tableKey, row, payer }
   ▼
src/routes/payer.js
   ├─ chặn tab chỉ đọc / bảng lạ / dòng ngoài vùng dữ liệu / dòng tổng
   ├─ withLock(`gid|tableKey`) — chạy tuần tự với lần ghi chi tiêu
   ├─ đọc lại đúng ô H trước khi ghi (chỉ ghi khi ô là TRUE/FALSE/trống)
   ├─ values.update 1 ô H = TRUE/FALSE  → công thức B/C/E của Sheet tự tính lại
   ├─ invalidateValuesCache() + ghi NHẬT KÝ ("đổi ai chi")
   └─ trả totals mới → client cập nhật dòng TỔNG, không cần tải lại trang
```

**Điểm dễ sai:**
- Chỉ ghi **1 ô checkbox** của dòng có sẵn — không thêm/xoá dòng, không đụng cột khác.
- Không copy checkbox "Ai Chi" khi chèn dòng mới (dòng mới mặc định Em trả).
- Dòng TỔNG phải khớp dòng tổng của Sheet: bỏ dòng tổng, bỏ cột ngày
  (tab thật đặt tên cột ngày là `TIỀN CHI CỦA ANH`).
