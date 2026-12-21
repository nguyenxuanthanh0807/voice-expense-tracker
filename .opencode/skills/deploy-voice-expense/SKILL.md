---
name: deploy-voice-expense
description: Deploy the Voice Expense Tracker to staging (default) or production (only when the user explicitly asks). Covers branches, Vercel environments, pre-flight checks, verification and rollback.
---

# Skill: Deploy Voice Expense Tracker

## Nguyên tắc bắt buộc

| Việc | Khi nào |
|---|---|
| **Deploy staging** | Mặc định, làm ngay khi sửa code xong |
| **Deploy production** | **CHỈ khi user nói rõ**: "deploy product", "lên production", "đẩy master"… |

- Không bao giờ tự ý push `master` khi chưa được yêu cầu.
- Luôn `npm test` trước khi push.

## Môi trường

| | Staging | Production |
|---|---|---|
| Nhánh Git | `staging` | `master` |
| URL | https://voice-expense-tracker-git-staging-voice-expense.vercel.app | https://voice-expense-tracker-murex.vercel.app |
| Vercel env | **Preview** | **Production** |
| Tab dữ liệu | `Bản sao của THÁNG 12` (gid `470002712`) | `THÁNG 12` (gid `1194278633`) |
| Mục đích | test thoải mái | dữ liệu thật |

## Quy trình deploy STAGING

```bash
git checkout staging
git pull --ff-only
# nếu có nhánh feature cần gộp:
git merge feat/<ten-nhanh> --no-edit
npm test                    # phải pass hết
git push                    # Vercel tự deploy Preview
```

Đợi ~60–90 giây rồi kiểm tra:

```bash
# trạng thái deploy (GitHub commit status)
curl -s https://api.github.com/repos/nguyenxuanthanh0807/voice-expense-tracker/commits/<sha>/status
```

Báo user: link staging + những gì cần test tay.

## Quy trình deploy PRODUCTION (chỉ khi được yêu cầu)

```bash
git checkout staging
git pull --ff-only
npm test                    # phải pass hết
# bump version package.json + package-lock.json, commit chore(release): v1.x.0
git push origin staging     # đợi CI "Test (Node 22.x)" xanh trên đúng commit này
git push origin staging:master
git tag v1.x.0 && git push origin v1.x.0
```

- **Không** push `staging:master` khi CI còn queued/đang chạy. Nếu GitHub báo
  `Bypassed rule violations ... Required status check "Test (Node 22.x)"` thì đợi CI xanh
  rồi kiểm tra lại production, hoặc rollback nếu lỗi.
- Sau khi Vercel deploy xong, xác nhận production đang chạy bản mới (không chỉ HTTP 200).

> ✅ **Repo app là clone riêng** tại `C:\Users\DELL\Projects\voice-expense-app`
> (`origin` = `voice-expense-tracker.git`). Repo test uTest nằm ở `F:/testing-resources`
> với `origin` riêng — hai nơi không còn dùng chung `.git`.
>
> Trước khi push, luôn kiểm tra:
> ```bash
> git remote -v        # phải thấy voice-expense-tracker.git
> ```
> Push production bằng `staging:master` (fast-forward). Có thể `git checkout master`
> trong repo này nếu cần, nhưng không bắt buộc.

Đợi deploy rồi kiểm tra:

| Kiểm tra | Kết quả đúng |
|---|---|
| `GET /` | 200, HTML có `g_id_signin` |
| `GET /dashboard` (không cookie) | 302 → `/?error=login` |
| `GET /api/tables` | 401 |
| `GET /api/auth/me` | `{"authRequired":true,"user":null}` |
| `GET /sw.js` | chứa `const CACHE = 'vet-v<N>'` mới nhất |
| Asset mới trong `sw.js` | trả 200 (vd `/js/audio-process.js?v=1`) |
| `GET /api/stt-status` (nếu sửa STT) | `enabled: true`, đúng model |

## Checklist trước khi lên production

- [ ] `npm test` + `npm run check:size` + `npm run check:assets` xanh
- [ ] CI `Test (Node 22.x)` xanh trên commit `staging` sẽ push
- [ ] Đã test trên staging
- [ ] Sửa JS/CSS/template → đã tăng `?v=` và `CACHE` trong `public/sw.js`
- [ ] Đã bump version `package.json` + `package-lock.json` và commit `chore(release)`
- [ ] Vercel env **Production** có: `GOOGLE_CLIENT_ID`, `SESSION_SECRET`, `OWNER_EMAIL`, `SPREADSHEET_ID`, `SHEET_GID` (= `1194278633`), `GOOGLE_SERVICE_ACCOUNT_JSON`
- [ ] OAuth Client có origin `https://voice-expense-tracker-murex.vercel.app`
- [ ] Đã sao lưu Google Sheet (File → Make a copy) nếu có thay đổi logic ghi
- [ ] User đã đồng ý deploy production

## Rollback

1. Vercel → **Deployments** → bản production trước → `⋯` → **Instant Rollback** (~10s)
2. Hoặc: `git revert -m 1 <merge-commit>` rồi push

## Lưu ý kỹ thuật

- **Đổi Environment Variables không tự deploy lại** → phải Redeploy.
- Sửa `public/js/ui.js`, `public/sw.js` hoặc template → **tăng `CACHE`** trong `public/sw.js` (`vet-vN`) để client nhận bản mới.
- Preview deployment mặc định bật **Vercel Authentication**; đã tắt để test trên điện thoại.
- Trên staging dùng tab test (gid `470002712`); **không ghi test vào tab thật**.
- Nếu buộc phải ghi thử vào tab thật: ghi xong **Hoàn tác ngay** và xoá dòng log test trong tab `NHẬT KÝ`.
- Repo đang deploy vào 2 project Vercel (`voice-expense-tracker` và `voice-expense-tracker-5ywf`); production dùng project đầu.
- Sau mỗi lần deploy production nên tạo tag: `git tag v1.x.0 && git push origin --tags` để dễ rollback/so sánh.

## Lệnh kiểm tra nhanh

```bash
# trạng thái git + remote (phải là voice-expense-tracker)
git status -sb
git remote -v

# test
npm test

# kiểm tra app đọc được Sheet + nhận diện bảng
npm run check

# giải thích app hiểu bảng thế nào
npm run explain -- --sheet "THÁNG 12"

# rà công thức (chỉ đọc)
npm run audit-formulas

# E2E trên tab test (ghi + hoàn tác + công thức)
npm run e2e -- --yes

# đặt cột NGÀY hiện ngày + giờ
npm run format-dates

# đổi cột ngày dropdown -> TEXT
npm run date-column-text -- --yes
```
