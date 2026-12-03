# =====================================================
# 🚀 DEPLOY HƯỚNG DẪN — Voice Expense Tracker
# Deploy lên Vercel/Render miễn phí
# =====================================================

## Option 1: Deploy trên Vercel (Khuyên dùng ⭐)

### Cách 1a: Deploy từ GitHub repo (DỄ NHẤT)

1. **Đăng nhập** https://vercel.com → chọn "Import Project"
2. Chọn repository `voice-expense-tracker`
3. **Configure Build Settings**:
   - Framework Preset → `Other`
   - Root Directory → để trống
4. **Environment Variables** (quan trọng!):
   ```
   GOOGLE_CLIENT_ID=<paste client id>
   GOOGLE_CLIENT_SECRET=<paste client secret>
   SESSION_SECRET=random_string_at_least_32_chars_long
   PORT=3000
   NODE_ENV=production
   BASE_URL=https://your-app-name.vercel.app
   SPREADSHEET_ID=1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0
   ```
5. Click **Deploy**! ✅

### Cách 1b: Deploy bằng Vercel CLI

```bash
npm i -g vercel
vercel login        # đăng nhập tài khoản Vercel
vercel              # trong thư mục project
vercel --prod       # deploy production
```

Set env vars trong Vercel Dashboard sau khi deploy xong.

---

## Option 2: Deploy trên Render

1. Đăng nhập https://render.com
2. New → **Web Service**
3. Connect GitHub repo `nguyenxuanthanh0807/voice-expense-tracker`
4. Configure:
   - Name: `voice-expense-tracker`
   - Runtime: `Node`
   - Build Command: `npm install`
   - Start Command: `node server.js`
5. Thêm Environment Variables giống như ở Vercel
6. Click **Create Web Service**

---

## Option 3: Deploy trên Railway

1. https://railway.app → New Project
2. Deploy from GitHub repo
3. Add environment variables
4. Auto-deploy mỗi khi push code

---

## ⚠️ Setup Google OAuth cho production URL

Sau khi deploy xong, bạn cần update redirect URI trong Google Cloud Console:

1. https://console.cloud.google.com/apis/credentials
2. Click vào OAuth Client ID của bạn
3. Thêm redirect URI mới:
   - Vercel: `https://your-app-name.vercel.app/auth/google/callback`
   - Render: `https://your-app.onrender.com/auth/google/callback`
4. Save

---

## 📌 Checklist trước khi deploy

- [ ] Đã tạo Google Cloud Project
- [ ] Đã enable Sheets API v4
- [ ] Đã tạo OAuth 2.0 Client ID  
- [ ] Đã share Google Sheet với email account
- [ ] Đã copy .env.example thành .env
- [ ] Đã điền đủ biến môi trường
- [ ] Đã thêm redirect URI cho production domain
