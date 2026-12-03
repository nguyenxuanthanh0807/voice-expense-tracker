# 🎤 Voice Expense Tracker

Web app ghi lại thu chi bằng giọng nói tiếng Việt, điền tự động vào Google Sheets.

## ✨ Tính năng

- 🎙️ **Ghi âm giọng nói** — Nhận diện tiếng Việt qua Web Speech API (không cần mua API)
- 📊 **Tự động điền Google Sheet** — Parse → append row vào sheet đúng tab
- 👥 **Multi-user OAuth** — 2 người dùng login bằng Google (Anh + Em)
- 💸 **Thông minh** — Phân tích lệnh: "mì cay 50k anh trả" → tự hiểu chi phí Anh 50.000đ
- 🆓 **HOÀN TOÀN MIỄN PHÍ** — Không cần domain, hosting, hay mua API gì cả

## 🚀 Cài đặt nhanh

### 1. Clone & Install

```bash
git clone <repo-url>
cd voice-expense-tracker
npm install
```

### 2. Setup Google Cloud (FREE)

1. Truy cập [Google Cloud Console](https://console.cloud.google.com/)
2. Tạo project mới → Enable **Google Sheets API v4**
3. Credentials → **OAuth 2.0 Client ID** → loại **Web application**
   - Redirect URI: `http://localhost:3000/auth/google/callback`
4. Download `credentials.json` và copy nội dung vào `.env`:

```env
GOOGLE_CLIENT_ID=<client-id-tu-google-cloud>
GOOGLE_CLIENT_SECRET=<client-secret-tu-google-cloud>
SESSION_SECRET=random_string_32_chars_at_least
SPREADSHEET_ID=1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0
PORT=3000
```

### 3. Cấp quyền cho Google Account truy cập Sheet

1. Mở Google Sheet: https://docs.google.com/spreadsheets/d/1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0/edit
2. File → Share → nhập email tài khoản Google đã tạo OAuth
3. Cấp quyền **Editor**

### 4. Chạy App

```bash
npm start          # Production
npm run dev        # Development (auto-reload)
```

Mở trình duyệt: http://localhost:3000

## 📱 Cách sử dụng

### Ghi nhận chi phí
1. Login bằng Google
2. Nhấn nút mic 🎙️ màu đỏ
3. Nói: **"mì cay năm mươi nghìn anh trả"** hoặc **"cơm tấm chín lăm k em trả"**
4. Xem dữ liệu đã parse → nhấn "Gửi vào Google Sheet"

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
| Authentication | Passport.js + Google OAuth 2.0 | Free |
| Voice Recognition | Web Speech API (browser built-in) | Free |
| Database | Google Sheets (API v4) | Free |
| Hosting | Vercel / Render / Railway | Free tier |
| Domain | yourapp.vercel.app | Free |
| SSL/HTTPS | Auto bởi hosting provider | Free |

## 🔒 Bảo mật

- Token OAuth lưu trong server-side session (không gửi cho client)
- `.env`, `credentials.json`, `token.json` nằm trong `.gitignore`
- Không lưu PII trong app

## 📁 Cấu trúc project

```
voice-expense-tracker/
├── server.js              # Express server chính
├── .env                   # Config secrets (không commit!)
├── package.json
├── public/
│   ├── js/
│   │   ├── recognition.js # Web Speech API handler
│   │   ├── parser.js      # Parse tiếng Việt → structured data
│   │   └── ui.js          # Giao diện tương tác
│   └── style.css
├── views/
│   ├── login.ejs          # Trang đăng nhập
│   └── dashboard.ejs      # Trang chính (mic + lịch sử)
└── README.md
```

## 🌐 Deploy lên Vercel (MIỄN PHÍ)

```bash
# Install Vercel CLI
npm i -g vercel

# Login Vercel
vercel login

# Deploy
vercel
```

Hoặc:
1. Push repo lên GitHub
2. Vào [vercel.com](https://vercel.com) → Connect GitHub repo
3. Set environment variables trong Vercel Dashboard
4. Deploy!

## 📄 License

MIT
