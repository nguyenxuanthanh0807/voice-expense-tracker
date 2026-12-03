# 🚀 DEPLOY 24/7 — Voice Expense Tracker

App cần chạy liên tục (máy tính tắt vẫn dùng được) → phải đưa lên host.

| Nền tảng | Miễn phí | 24/7 thật? | HTTPS (mic) | Ghi chú |
|---|---|---|---|---|
| **Vercel** ⭐ | Có | ✅ Không ngủ | ✅ | Serverless, không cần thẻ |
| Render | Có | ❌ Ngủ sau 15 phút | ✅ | Lần đầu mở chậm ~30–60s |
| Railway | Trial $5 | ✅ | ✅ | Hết credit phải trả |

---

## Cách 1: Vercel + GitHub (dễ nhất, không cần cài gì)

### Bước 1 — Push code lên GitHub

```bash
git add .
git commit -m "chore: prepare deploy"
git push
```

### Bước 2 — Import project

1. Vào https://vercel.com/new
2. Chọn **Import Git Repository** → repo `voice-expense-tracker`
3. **Framework Preset**: `Other`
4. **Root Directory**: để trống
5. **Build & Output Settings**: để mặc định (đã có `vercel.json`)
6. Chưa bấm Deploy — sang bước 3 trước

### Bước 3 — Thêm Environment Variables

Trong mục **Environment Variables**, thêm 3 biến:

| Name | Value |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_JSON` | **toàn bộ nội dung** file `credentials.json` (1 dòng) |
| `SPREADSHEET_ID` | `1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0` |
| `SHEET_GID` | `1194278633` |

Lấy nội dung JSON để dán (PowerShell):

```powershell
Get-Content credentials.json -Raw | Set-Clipboard
```

→ Nội dung đã nằm trong clipboard, dán vào ô Value.

### Bước 4 — Deploy

Bấm **Deploy** → đợi ~1 phút → nhận link dạng:

```
https://voice-expense-tracker-xxxx.vercel.app
```

Mở link đó trên điện thoại → mic hoạt động luôn (có HTTPS).

---

## Cách 2: Vercel CLI

```bash
npm i -g vercel
vercel login        # đăng nhập bằng GitHub/Google
vercel              # deploy preview
vercel --prod       # deploy production
```

Set env vars (làm 1 lần):

```bash
vercel env add GOOGLE_SERVICE_ACCOUNT_JSON production
vercel env add SPREADSHEET_ID production
vercel env add SHEET_GID production
vercel --prod
```

---

## Cách 3: Render

1. https://render.com → **New → Web Service** → connect repo
2. Build Command: `npm install`
3. Start Command: `node server.js`
4. Environment Variables: giống bảng ở trên
5. Create

⚠️ Free tier ngủ sau 15 phút không truy cập → lần mở sau chậm. Muốn luôn thức: gói $7/tháng.

---

## Sau khi deploy — kiểm tra

| Kiểm tra | Cách |
|---|---|
| Trang chủ | Mở `https://<domain>/` → thấy nút "Bắt đầu ghi chi phí" |
| Đọc được Sheet | Vào `/dashboard` → dropdown hiện đủ tab + bảng |
| API | `https://<domain>/api/tables` → JSON danh sách bảng |
| Ghi thật | Bấm mic (hoặc gõ tay) → "mì cay 50k anh trả" → Ghi |

Nếu `/dashboard` báo `403` → chưa share Sheet cho email service account:

```
id-voice-expense@voice-expense-tracker-516606.iam.gserviceaccount.com
```

---

## Lưu ý quan trọng

- **Không commit** `credentials.json` và `.env` (đã có trong `.gitignore` + `.vercelignore`)
- Trên Vercel, app đọc credentials từ biến `GOOGLE_SERVICE_ACCOUNT_JSON`, không cần file
- Serverless có "cold start" ~1 giây ở lần truy cập đầu, sau đó nhanh
- Vercel Hobby: giới hạn 100 GB-hàm/tháng — app này dùng rất ít, thoải mái
- Đổi code → `git push` là Vercel tự deploy lại

## Cấu trúc deploy

```
api/index.js     # entry point cho Vercel (export Express app)
vercel.json      # cấu hình build + include views/, public/
.vercelignore    # không đưa credentials.json, .env, scripts/... lên host
.github/workflows/ci.yml      # CI: test + kiểm tra cú pháp
.github/workflows/deploy.yml  # CD tay: gọi Vercel Deploy Hook
```

## CI/CD

| Thành phần | Ai chạy | Khi nào |
|---|---|---|
| Test + syntax check | GitHub Actions (`ci.yml`) | mỗi push / pull request |
| Deploy production | Vercel Git integration | mỗi push lên `master` |
| Deploy tay | GitHub Actions (`deploy.yml`) | bấm Run workflow |

Muốn dùng deploy tay:

1. Vercel → Project → **Settings → Git → Deploy Hooks** → Create Hook (branch `master`)
2. Copy URL hook
3. GitHub repo → **Settings → Secrets and variables → Actions** → New secret
   - Name: `VERCEL_DEPLOY_HOOK`
   - Value: URL vừa copy
4. Vào tab **Actions** → *Deploy (Vercel)* → **Run workflow**

Chưa cấu hình secret thì workflow chỉ in thông báo và bỏ qua, không fail.
