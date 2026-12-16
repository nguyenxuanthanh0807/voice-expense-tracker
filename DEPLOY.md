# 🚀 Hướng dẫn Deploy — Voice Expense Tracker

App cần chạy 24/7 (tắt máy tính vẫn dùng được trên điện thoại) nên phải đưa lên host.
Tài liệu này hướng dẫn deploy **Vercel** (khuyến nghị), kèm cách deploy tay, cách cập nhật
bản mới và các lỗi thường gặp.

---

## 0. Tổng quan

| Nền tảng | Miễn phí | 24/7 thật? | HTTPS (mic) | Ghi chú |
|---|---|---|---|---|
| **Vercel** ⭐ | Có | ✅ Không ngủ | ✅ | Serverless, không cần thẻ |
| Render | Có | ❌ Ngủ sau 15 phút | ✅ | Lần đầu mở chậm ~30–60s |
| Railway | Trial $5 | ✅ | ✅ | Hết credit phải trả |

**Link production hiện tại:** https://voice-expense-tracker-murex.vercel.app

---

## 1. Chuẩn bị trước khi deploy

Cần có đủ 3 thứ:

### 1.1. File `credentials.json` (Service Account)

Tạo tại https://console.cloud.google.com → **IAM & Admin → Service Accounts → Keys → Add key (JSON)**.
Chi tiết: [SERVICE-ACCOUNT-SETUP.md](SERVICE-ACCOUNT-SETUP.md).

Lấy nội dung JSON để dán lên Vercel (PowerShell):

```powershell
Get-Content credentials.json -Raw | Set-Clipboard
```

### 1.2. ID của Google Sheet

Từ link Sheet:

```
https://docs.google.com/spreadsheets/d/1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0/edit#gid=1194278633
                                       └──────── SPREADSHEET_ID ────────┘       └─ SHEET_GID ─┘
```

### 1.3. Share Sheet cho Service Account (quyền Editor)

Mở `credentials.json` → copy `client_email`, rồi vào Google Sheet → **Share** → dán email → **Editor**.

> Với project này, email là:
> `id-voice-expense@voice-expense-tracker-516606.iam.gserviceaccount.com`

> ⚠️ Quên bước này là lỗi phổ biến nhất: app deploy thành công nhưng `/dashboard` báo **403**.

### 1.4. (Nên bật) Đăng nhập Google

App dùng **Google Identity Services** để đăng nhập; server chỉ cần **Client ID** (không cần Client Secret).

1. Google Cloud Console → **APIs & Services → OAuth consent screen**
   - User type: **External** → Publishing status: **Testing**
   - **Test users**: thêm email của bạn và người dùng (tối đa 100, không cần Google verify)
2. **Credentials → Create Credentials → OAuth client ID**
   - Application type: **Web application**
   - **Authorized JavaScript origins**:
     ```
     https://voice-expense-tracker-murex.vercel.app
     http://localhost:3000
     ```
     (thêm domain preview nếu muốn test trên nhánh, vd
     `https://voice-expense-tracker-git-feat-google-login-<team>.vercel.app`)
3. Copy **Client ID** → dùng cho biến `GOOGLE_CLIENT_ID` (mục 2).

**Bỏ trống `GOOGLE_CLIENT_ID`** → app chạy như cũ, **không có đăng nhập** (ai có link cũng ghi được).
Bật lên thì `/dashboard` và mọi `/api/*` đều yêu cầu đăng nhập.

**Quản lý người được phép** — tab `Người Dùng` trong chính file Sheet (app tự tạo lần đầu):

| Email | Tên | Vai trò | Trạng thái | Ghi chú |
|---|---|---|---|---|
| nguyenthuythanh9999@gmail.com | Admin | owner | hoạt động | tự tạo |
| em@gmail.com | Em | editor | hoạt động | |

- `OWNER_EMAIL` (env) **luôn** được phép, kể cả khi tab bị sửa sai → không bao giờ tự khoá mình ra ngoài.
- Thêm người: thêm dòng mới. Chặn người: đổi `Trạng thái` = `tạm dừng`.
- Thay đổi có hiệu lực sau **≤60 giây** (cache), không cần deploy lại.

**Nhật ký** — tab `NHẬT KÝ` (app tự tạo): ghi lại mọi lần **đăng nhập / ghi / hoàn tác / lỗi / từ chối**,
kèm email người thao tác.

---

## 2. Cách 1 — Vercel + GitHub (khuyến nghị)

### Bước 1 — Push code lên GitHub

```bash
git add .
git commit -m "chore: prepare deploy"
git push origin master
```

### Bước 2 — Import project

1. Vào https://vercel.com/new
2. **Import Git Repository** → chọn repo `voice-expense-tracker`
3. **Framework Preset**: `Other`
4. **Root Directory**: để trống
5. **Build & Output Settings**: để mặc định (đã có `vercel.json`)

### Bước 3 — Thêm Environment Variables

Trong mục **Environment Variables**:

| Name | Bắt buộc | Value |
|---|---|---|
| `GOOGLE_SERVICE_ACCOUNT_JSON` | ✅ | **toàn bộ nội dung** `credentials.json` (dán 1 dòng) |
| `SPREADSHEET_ID` | ✅ | `1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0` |
| `SHEET_GID` | ✅ | `1194278633` |
| `GOOGLE_CLIENT_ID` | nên có | OAuth Client ID (mục 1.4) — bỏ trống thì app **không có đăng nhập** |
| `SESSION_SECRET` | nên có | chuỗi ngẫu nhiên ≥ 32 ký tự để ký cookie phiên |
| `OWNER_EMAIL` | nên có | `nguyenthuythanh9999@gmail.com` — admin, luôn có quyền |
| `APP_TIMEZONE` | — | `Asia/Ho_Chi_Minh` (mặc định đã đúng) |
| `UNDO_SECRET` | — | khoá ký token Hoàn tác (mặc định lấy theo `SPREADSHEET_ID`) |

> Tạo `SESSION_SECRET` nhanh:
> ```bash
> node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
> ```

> `GOOGLE_APPLICATION_CREDENTIALS` chỉ dùng khi chạy ở máy — **không** cần trên Vercel.
> `PORT` cũng không cần, Vercel tự cấp.

### Bước 4 — Deploy

Bấm **Deploy** → đợi ~1 phút → nhận link:

```
https://voice-expense-tracker-xxxx.vercel.app
```

Mở link trên điện thoại → mic hoạt động luôn (có HTTPS).

### Bước 5 — Kiểm tra (xem mục 5)

---

## 3. Cách 2 — Vercel CLI

```bash
npm i -g vercel
vercel login          # đăng nhập bằng GitHub/Google

vercel                # deploy bản preview
vercel --prod         # deploy production
```

Thêm env vars (làm 1 lần, mỗi biến nhập value rồi Enter):

```bash
vercel env add GOOGLE_SERVICE_ACCOUNT_JSON production
vercel env add SPREADSHEET_ID production
vercel env add SHEET_GID production
vercel --prod
```

> Nếu project đã có sẵn trên Vercel: chạy `vercel link` trước để nối thư mục local với project.

---

## 4. Cách 3 — Render

1. https://render.com → **New → Web Service** → connect repo
2. **Build Command**: `npm install`
3. **Start Command**: `node server.js`
4. **Environment Variables**: giống bảng ở mục 2
5. **Create**

⚠️ Free tier ngủ sau 15 phút không truy cập → lần mở sau chậm ~30–60s. Muốn luôn thức: gói $7/tháng.

---

## 5. Sau khi deploy — checklist kiểm tra

| # | Kiểm tra | Cách | Kết quả đúng |
|---|---|---|---|
| 1 | Trang chủ | mở `https://<domain>/` | thấy nút "Bắt đầu ghi chi phí" |
| 2 | Đọc được Sheet | mở `/dashboard` | dropdown hiện đủ tab + bảng |
| 3 | API | mở `/api/tables` | JSON danh sách bảng |
| 4 | Ghi thật | bấm mic → "mì cay 50k" → Ghi | toast "✅ Đã ghi … dòng X" |
| 5 | Công thức | xem dòng vừa ghi trong Sheet | các cột công thức vẫn chạy |

Nếu `/dashboard` báo **403** → chưa share Sheet cho service account (mục 1.3).

---

## 6. Cập nhật bản mới (sau khi sửa code)

### Tự động (mặc định)

```bash
git add .
git commit -m "feat: ..."
git push origin master
```

→ Vercel **tự deploy** mỗi lần push lên `master`. Theo dõi ở tab **Deployments**.

### Deploy tay bằng GitHub Actions (khi cần)

1. Vercel → Project → **Settings → Git → Deploy Hooks** → Create Hook (branch `master`)
2. Copy URL hook
3. GitHub repo → **Settings → Secrets and variables → Actions** → New secret
   - Name: `VERCEL_DEPLOY_HOOK`
   - Value: URL vừa copy
4. GitHub → tab **Actions** → *Deploy (Vercel)* → **Run workflow**

Chưa cấu hình secret thì workflow chỉ in thông báo rồi bỏ qua, không fail.

### ⚠️ Đổi Environment Variables

Sửa env trên Vercel **không** tự áp dụng — phải vào **Deployments → ⋯ → Redeploy**.

---

## 7. CI/CD

| Thành phần | Ai chạy | Khi nào |
|---|---|---|
| Test + kiểm tra cú pháp | GitHub Actions (`ci.yml`) | mỗi push / pull request |
| Deploy production | Vercel Git integration | mỗi push lên `master` |
| Deploy tay | GitHub Actions (`deploy.yml`) | bấm Run workflow |

CI chạy: `node --check` các file JS, validate `manifest.webmanifest` + `vercel.json`,
`npm test`, và khởi động app thử (không cần credentials).

### Hạn mức Vercel Hobby & tiết kiệm deployment

| Giới hạn (Hobby) | Mức |
|---|---|
| Deployment / ngày | 100 (toàn account) |
| Build / giờ | 100 (burst ~60 trong 5 phút) |
| Build đồng thời | 1 |
| Build-phút / tháng | 6.000 |
| Data transfer | 100 GB / tháng |
| Mục đích | **phi thương mại** |

- `vercel.json` chỉ deploy `staging` + `master` (`git.deploymentEnabled`) → nhánh `feat/*`
  **không** tạo Preview. Cần test riêng một nhánh: tạm thêm `"feat/<ten>": true`, push,
  test xong đổi lại.
  Lưu ý minimatch: `*` **không** khớp dấu `/`, nên dùng `"**": false` cho nhánh kiểu `feat/x`.
- Repo từng nối **2 project Vercel** (`voice-expense-tracker` và `voice-expense-tracker-5ywf`),
  mỗi push tạo 2 deployment. Project `-5ywf` đã được **disconnect** để giảm 50%.
- Vượt 100 deployment/ngày → chờ 24 giờ; hết build-phút → chờ chu kỳ.
- Hobby chỉ dùng phi thương mại; dùng cho công việc/khách hàng → cần Pro.

> Nếu `git push` bị từ chối với lỗi
> `refusing to allow a Personal Access Token to create or update workflow`,
> token đang thiếu scope **`workflow`** → tạo PAT mới có `repo` + `workflow`,
> hoặc đăng nhập bằng Git Credential Manager / SSH.

---

## 8. Lỗi thường gặp

| Hiện tượng | Nguyên nhân | Cách sửa |
|---|---|---|
| `/dashboard` báo **403** | Chưa share Sheet cho service account | Share quyền **Editor** cho `client_email` |
| Đăng nhập báo `origin_mismatch` | Domain chưa khai báo trong OAuth Client | Thêm origin vào **Authorized JavaScript origins** (mục 1.4) |
| Đăng nhập báo "Email này không có quyền" | Email chưa có trong tab `Người Dùng` | Thêm dòng vào tab `Người Dùng` (chờ ≤60s) |
| Bị đăng xuất liên tục | Thiếu `SESSION_SECRET` (mỗi lần deploy đổi khoá) | Đặt `SESSION_SECRET` cố định |
| Không đăng nhập được trên iPhone (PWA) | Google chặn sign-in trong chế độ standalone | Mở link bằng **Safari** để đăng nhập, sau đó mở lại PWA |
| **500** "Chưa cấu hình Service Account" | Thiếu/sai `GOOGLE_SERVICE_ACCOUNT_JSON` | Dán lại JSON **trên 1 dòng**, giữ nguyên `\n` trong `private_key` |
| Mic không bấm được | Trang chạy HTTP (không phải HTTPS) | Dùng link `https://…`; hoặc dùng nút **Gõ tay** |
| Sửa code rồi mà app vẫn như cũ | Service worker cache JS (`ui-*.js`, `stats-*.js`, `/shared/*.js`) | Tải lại app **2 lần** / xoá cache trình duyệt |
| Ghi báo lỗi `protected cell` | Vùng đó bị khoá trong Sheet | Sheet → Data → Protect → bỏ bảo vệ vùng cần ghi |
| Cột `NGÀY` chỉ hiện ngày | Cột Table kiểu `DATE` | `npm run format-dates` |
| `NGÀY` hiện số `46359,64861` | Cột Table kiểu `DROPDOWN` | `npm run date-column-text -- --yes` |
| Cột công thức bị trống | App ghi đè ô trống | Đã sửa: chỉ ghi ô có dữ liệu + copy công thức dòng trên |
| Dòng mới nằm cuối bảng | Bảng hết dòng trống | Bình thường: app chèn dòng mới ngay trên dòng tổng |
| Push bị từ chối (workflow) | PAT thiếu scope `workflow` | Tạo PAT mới có `repo` + `workflow` |

---

## 9. Bảo mật

- **Không commit** `credentials.json` và `.env` (đã có trong `.gitignore` + `.vercelignore`).
- Trên Vercel, credentials đọc từ biến `GOOGLE_SERVICE_ACCOUNT_JSON`, không cần file.
- Không đưa token GitHub vào URL remote dạng `https://<token>@github.com/...`
  (token sẽ lộ trong `.git/config`). Dùng SSH key hoặc Git Credential Manager.
- Token/PAT từng bị lộ → **thu hồi và tạo mới** ngay.
- File Service Account key bị lộ → xoá key trong Google Cloud rồi tạo key mới.

---

## 10. Cấu trúc file phục vụ deploy

```
api/index.js                  # entry point cho Vercel (export Express app)
vercel.json                   # build @vercel/node + include views/, public/, shared/
.vercelignore                 # không đưa credentials.json, .env, scripts/, cycles/... lên host
.github/workflows/ci.yml      # CI: test + kiểm tra cú pháp
.github/workflows/deploy.yml  # CD tay: gọi Vercel Deploy Hook
```

Lưu ý khi serverless:

- **Cold start** ~1 giây ở lần truy cập đầu, sau đó nhanh.
- Vercel Hobby: 100 deployment/ngày, 6.000 build-phút/tháng, 1 build đồng thời — app này dùng rất ít.
- App **không lưu state** trên server; mọi dữ liệu nằm trong Google Sheet.
- Token Hoàn tác ký bằng `UNDO_SECRET` (hoặc `SPREADSHEET_ID`) nên vẫn dùng được
  giữa các lần gọi hàm khác nhau.

---

## 11. Môi trường Staging (test trước khi lên production)

| | Production | Staging |
|---|---|---|
| Nhánh Git | `master` | `staging` |
| Vercel | Environment **Production** | Environment **Preview** |
| URL | https://voice-expense-tracker-murex.vercel.app | https://voice-expense-tracker-git-staging-voice-expense.vercel.app |
| Tab dữ liệu | `THÁNG 12` — gid `1194278633` | `Bản sao của THÁNG 12` — gid `470002712` |
| Dữ liệu | thật | test, ghi/xoá thoải mái |

### Cấu hình Staging (Vercel → Environment Variables → Preview)

| Biến | Giá trị |
|---|---|
| `SPREADSHEET_ID` | `1Z-DQR_dZCUDLKvjWcfJK4kncQlSuiDGGNEpsZHxgKT0` (cùng file) |
| `SHEET_GID` | `470002712` (tab test) |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | JSON service account |
| `GOOGLE_CLIENT_ID` | OAuth Client ID |
| `SESSION_SECRET` | chuỗi random ≥ 32 ký tự |
| `OWNER_EMAIL` | `nguyenthuythanh9999@gmail.com` |

> Thêm origin staging vào **Authorized JavaScript origins** của OAuth Client:
> `https://voice-expense-tracker-git-staging-voice-expense.vercel.app`

### Quy trình

```bash
# 1. Đưa code cần test lên staging
git switch staging
git merge feat/<ten-nhanh>
git push                       # Vercel tự deploy preview cho staging

# 2. Test trên link staging

# 3. Ổn rồi mới lên production
git push origin staging:master # Vercel deploy production
```

### Lưu ý

- Preview deployment mặc định bật **Vercel Authentication** → mở bằng trình duyệt đang
  đăng nhập Vercel, hoặc tắt ở **Settings → Deployment Protection** nếu muốn mở trên điện thoại.
- Nhánh `feat/*` **không** tự tạo Preview (`vercel.json` → `git.deploymentEnabled`).
  Test bằng cách merge vào `staging`, hoặc tạm bật riêng nhánh đó.
- Tab `Người Dùng` và `NHẬT KÝ` nằm trong cùng file nên **dùng chung** với production.
  Muốn tách hoàn toàn: copy cả file Sheet, đổi `SPREADSHEET_ID` cho Preview.
- Sau khi đổi Environment Variables phải **Redeploy** nhánh `staging`.
