# 🎤 Voice Expense Tracker

[![CI](https://github.com/nguyenxuanthanh0807/voice-expense-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/nguyenxuanthanh0807/voice-expense-tracker/actions/workflows/ci.yml)

Web app ghi lại thu chi bằng giọng nói tiếng Việt, điền tự động vào Google Sheets.

## ✨ Tính năng

- 🎙️ **Ghi âm giọng nói** — Nhận diện tiếng Việt qua Web Speech API (không cần mua API)
- ⌨️ **Gõ tay dự phòng** — Máy không có micro / mở bằng HTTP vẫn dùng được
- 📊 **Tự động điền Google Sheet** — Parse → chèn dòng vào đúng bảng
- 📋 **Chọn sheet & bảng** — Tự liệt kê mọi tab trong Doc và mọi bảng trong tab
- ↩️ **Hoàn tác 5 phút** — Ghi nhầm thì xoá lại ngay, không cần mở Sheet
- 📱 **Cài như app (PWA)** — Thêm vào màn hình chính, mở toàn màn hình, có icon riêng
- 🔐 **Đăng nhập Google** — Chỉ email trong tab `Người Dùng` mới vào được; nhớ phiên 30 ngày
- 🧾 **Nhật ký ai nhập** — Tab `NHẬT KÝ` ghi lại mọi lần ghi / hoàn tác / đăng nhập / lỗi
- 💡 **Gợi ý chi tiêu** — Rule miễn phí (so tháng trước, tuần cao, khoản lặp lại…); lớp AI tuỳ chọn
- 🎯 **Mục tiêu chi tiêu** — 4 loại (tiết kiệm, chi tối đa, thu nhập, theo nhóm), nhiều mục tiêu/tháng
- 💸 **Thông minh** — Phân tích lệnh: "mì cay 50k anh trả" → tự hiểu chi phí Anh 50.000đ
- 🆓 **HOÀN TOÀN MIỄN PHÍ** — Không cần domain, hosting, hay mua API gì cả

## 🏗️ Kiến trúc & tài liệu cho dev

Code được tách thành module nhỏ trong `src/` (mỗi file < 350 dòng), `server.js` chỉ còn ~200 dòng.

| Tài liệu | Nội dung |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Sơ đồ thư mục, luồng 1 request, quy ước code |
| [docs/FLOWS.md](docs/FLOWS.md) | 3 luồng chính: ghi khoản chi, hoàn tác, đăng nhập |
| [docs/SHEET-MODEL.md](docs/SHEET-MODEL.md) | Cấu trúc Sheet: cột nào app ghi, cột nào công thức |
| [docs/ONBOARDING.md](docs/ONBOARDING.md) | Cài đặt + 3 bài tập cho người mới |
| [docs/AI-ADVICE.md](docs/AI-ADVICE.md) | Gợi ý chi tiêu: rule + lớp AI tuỳ chọn |
| [docs/GOALS.md](docs/GOALS.md) | 4 loại mục tiêu chi tiêu + khoảng ngày A–B |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Lỗi thường gặp → mở file nào |
| [docs/HUONG-DAN-PHAN-QUYEN.md](docs/HUONG-DAN-PHAN-QUYEN.md) | Phân quyền: khách chỉ dùng app, không sửa Sheet |

Công cụ chẩn đoán (chỉ đọc): `npm run check`, `npm run explain -- --sheet "THÁNG 12"`,
`npm run audit-formulas`. E2E trên tab test: `npm run e2e -- --yes`.

## 🚀 Cài đặt nhanh

### 1. Clone & Install

```bash
git clone <repo-url>
cd voice-expense-tracker
npm install
```

### 2. Setup Google Service Account (FREE)

1. Truy cập [Google Cloud Console](https://console.cloud.google.com/)
2. Tạo project mới → Enable **Google Sheets API v4**
3. Credentials → **Service Account** → tạo mới → **Keys → Add key → JSON**
4. Đổi tên file vừa tải thành `credentials.json`, đặt vào thư mục gốc project

👉 Hướng dẫn chi tiết từng bước: **[SERVICE-ACCOUNT-SETUP.md](SERVICE-ACCOUNT-SETUP.md)**

### 3. Cấp quyền cho Service Account truy cập Sheet

1. Mở `credentials.json` → copy giá trị `client_email`
   (vd `voice-expense@my-project.iam.gserviceaccount.com`)
2. Mở Google Sheet: https://docs.google.com/spreadsheets/d/1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0/edit
3. File → Share → dán email trên → cấp quyền **Editor**

> Muốn dùng **file Sheet khác**? Xem: **[docs/HUONG-DAN-DOI-SHEET.md](docs/HUONG-DAN-DOI-SHEET.md)**
> (đổi `SPREADSHEET_ID` / `SHEET_GID` trên Vercel + `.env`, nhớ share quyền lại).

### 4. Chạy App

```bash
npm start          # Production
npm run dev        # Development (auto-reload)
```

Mở trình duyệt: http://localhost:3000

## 📱 Cách sử dụng

### Ghi nhận chi phí
1. Mở app (không cần đăng nhập)
2. Chọn **Sheet (tab)** → chọn **bảng** (app hiện đúng tên bảng như trong Google Sheet)
3. Nhấn mic 🎙️ (hoặc gõ tay) và nói: **"mì cay năm mươi nghìn anh trả"**
4. Xem dữ liệu đã parse → nhấn "Ghi vào Google Sheet"

Khi ghi, app:
- Lưu **ngày + giờ** vào cột `NGÀY`
- Ghi **nội dung + số tiền** vào cột `Ghi chú` (vd: `Mì cay — 50.000 đ`)
- **Để trống** các cột tiền (`Chi phí (em trả)`, `Chi phí (anh trả)`, `Tiền ứng (quỹ)`) và cột `Đã phê duyệt` — bạn vào Sheet phân loại ai trả sau
- **Không ghi đè cột công thức**: chỉ ghi đúng những ô có dữ liệu, các cột tính toán (`Chênh lệch`, `Tiền quỹ`, `Trạng thái`…) được copy công thức của dòng phía trên xuống nên tự chạy
- Điền vào **dòng trống đầu tiên** của bảng (dòng bạn đã kéo sẵn công thức); khi hết dòng trống mới chèn dòng mới ngay trên dòng tổng
- Hiện thanh **↩ Hoàn tác** (5 phút) để xoá lại nếu ghi nhầm

### Tự động điền tiền khi phê duyệt

Cài thêm 1 Apps Script (2 phút) để khi bạn chọn `Anh`/`Em` ở cột **Đã phê duyệt**,
số tiền trong ghi chú tự chuyển vào cột tương ứng.

👉 Hướng dẫn: **[docs/HUONG-DAN-PHE-DUYET.md](docs/HUONG-DAN-PHE-DUYET.md)**

### Cài lên điện thoại (PWA)

Mở link bằng Chrome/Safari → menu → **Thêm vào màn hình chính**.
App chạy toàn màn hình, có icon riêng, không có thanh địa chỉ.

### Kiểm tra trước khi ghi (không ghi gì cả)

```bash
npm run check                 # kiểm tra tất cả tab
npm run check -- 1194278633   # kiểm tra 1 tab theo gid
```

Script sẽ in ra: bảng nào được nhận diện, dòng cuối của bảng, và **dòng mà app sẽ chèn vào**
— chạy được cả khi chưa có `credentials.json` (chỉ cần Sheet để chế độ public view).

## 📱 Mở trên điện thoại

Khi chạy `npm start`, terminal in ra địa chỉ LAN, ví dụ:

```
🎤 Voice Expense Tracker đang chạy
   Máy tính : http://localhost:3000
   Điện thoại (cùng WiFi): http://192.168.2.235:3000
```

1. Điện thoại **kết nối cùng WiFi** với máy tính
2. Mở `http://<IP-LAN>:3000`
3. Nếu vẫn không vào được:
   - Kiểm tra Windows Firewall đang cho phép `Node.js` (Inbound)
   - Router đang bật "AP/Client isolation" → tắt đi
   - Điện thoại dùng 4G hoặc WiFi khác → phải cùng mạng

> ⚠️ Mở bằng `http://` thì Chrome/Safari **chặn micro** (bắt buộc HTTPS).
> Khi đó dùng ô **"⌨️ Hoặc gõ câu nói"** — mọi thứ còn lại vẫn hoạt động bình thường.
> Muốn dùng micro trên điện thoại: tạo tunnel HTTPS nhanh bằng cloudflared:
>
> ```bash
> cloudflared tunnel --url http://localhost:3000
> ```
>
> Rồi mở link `https://...trycloudflare.com` trên điện thoại.

### Quick Commands
- 💸 **Ghi nhận chi phí** — Chuyển sang tab Chi phí
- 💰 **Ghi nhận thu nhập** — Chuyển sang tab Thu nhập
- 🏦 **Quỹ** — Ghi nhận xuất quỹ

### Ví dụ lệnh thoại

| Lệnh thoại | Kết quả |
|-----------|---------|
| "mì cay 50 nghìn anh trả" | Chi phí Anh, mì cay, 50.000đ |
| "cơm tấm chín lăm k em trả" | Chi phí Em, cơm tấm, 95.000đ |
| "thu nhập hôm nay sáu trăm năm mươi nghìn" | Thu nhập, 650.000đ |
| "xuất quỹ tuần mười hai ba mốt tháng mười hai" | Ghi nhận quỹ tuần 12-13/12 |
| "năm mươi lăm nghìn anh trả bánh mì" | Chi phí Anh, 55.000đ, bánh mì |

## 🏗️ Công nghệ

| Thành phần | Giải pháp | Chi phí |
|-----------|----------|---------|
| Framework | Node.js + Express | Free |
| Authentication | Google Service Account (server-side) | Free |
| Voice Recognition | Web Speech API (browser built-in) | Free |
| Database | Google Sheets (API v4) | Free |
| Hosting | Vercel / Render / Railway | Free tier |
| Domain | yourapp.vercel.app | Free |
| SSL/HTTPS | Auto bởi hosting provider | Free |

## 🔄 CI/CD

```
push / pull request
   └─ GitHub Actions (ci.yml)
        ├─ npm ci
        ├─ node --check (server, api, public/js, scripts)
        ├─ npm test            → unit test + route test (không cần credentials)
        └─ khởi động app + gọi thử trang chủ

push lên master
   └─ Vercel tự build & deploy (~30s)  ← CD chính
```

- **CI**: `.github/workflows/ci.yml` — chạy trên Node 20 và 22
- **CD**: Vercel Git integration, không cần cấu hình gì thêm
- **Deploy tay**: `.github/workflows/deploy.yml` (Actions → Deploy (Vercel) → Run workflow)
  - Cần secret `VERCEL_DEPLOY_HOOK` (Vercel → Project → Settings → Git → Deploy Hooks)
  - Chưa có secret thì workflow tự bỏ qua, không báo lỗi

Chạy test ở máy:

```bash
npm test        # toàn bộ test, không cần credentials
npm run check   # dry-run trên Sheet thật (không ghi)
npm run health  # kiểm tra cấu trúc tất cả tab dữ liệu (chỉ đọc)
npm run backup:all  # dump values+formulas tất cả tab ra backups/ (chỉ đọc Sheet)
npm run verify  # kiểm tra credentials + kết nối
```

## 🔒 Bảo mật

- Service Account key chỉ nằm ở server, không gửi xuống client
- `.env`, `credentials.json`, `token.json` nằm trong `.gitignore`
- Không lưu PII trong app

## 📁 Cấu trúc project

```
voice-expense-tracker/
├── server.js              # Express server chính
├── scripts/
│   ├── check-sheet.js     # Dry-run: kiểm tra nhận diện bảng (npm run check)
│   ├── format-dates.js    # Đặt cột NGÀY hiện ngày + giờ (npm run format-dates)
│   └── date-column-to-text.js # Đổi cột ngày dropdown → TEXT (npm run date-column-text)
├── docs/
│   ├── HUONG-DAN-DOI-SHEET.md # Đổi file Sheet / tab mặc định
│   └── HUONG-DAN-PHE-DUYET.md # Apps Script tự điền tiền khi phê duyệt
├── DEPLOY.md              # Hướng dẫn deploy (Vercel / Render / CI-CD)
├── credentials.json       # Service Account key (không commit!)
├── .env                   # Config (không commit!)
├── package.json
├── public/
│   └── js/
│       ├── recognition.js # Web Speech API handler
│       ├── parser.js      # Parse tiếng Việt → structured data
│       ├── ui-*.js        # Giao diện: bảng/form/ghi/lịch sử/tiện ích
│       ├── stats-*.js     # Trang thống kê: core/render/goals/form/popups
│       └── sw.js          # Service worker (PWA)
├── shared/                # Module dùng chung server + browser (week.js, format.js)
├── src/                   # Logic server (hàm thuần + routes)
├── test/                  # Unit test + test route (Sheets giả)
├── views/
│   ├── welcome.ejs        # Trang giới thiệu (không có login)
│   ├── dashboard.ejs      # Trang chính (mic + gõ tay + lịch sử)
│   ├── stats.ejs          # Trang thống kê
│   └── partials/          # CSS tách riêng của dashboard/stats
└── README.md
```

## 🌐 Deploy lên Vercel (MIỄN PHÍ)

**Hướng dẫn đầy đủ: [DEPLOY.md](DEPLOY.md)** — chuẩn bị credentials, env vars,
deploy tay, cập nhật bản mới và các lỗi thường gặp.

Tóm tắt nhanh:

```bash
# Cách 1: Vercel CLI
npm i -g vercel
vercel login
vercel --prod
```

Cách 2: push repo lên GitHub → [vercel.com/new](https://vercel.com/new) → Import repo
→ thêm 3 biến `GOOGLE_SERVICE_ACCOUNT_JSON`, `SPREADSHEET_ID`, `SHEET_GID` → Deploy.

> Nhớ **share Google Sheet cho service account** (quyền Editor), nếu không `/dashboard` sẽ báo 403.

## 📄 License

MIT
