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
git push origin staging:master
```

> ⚠️ **Không** chạy `git checkout master` trong worktree này — `master` đang được
> checkout ở `F:/testing-resources`. Push trực tiếp `staging:master` (fast-forward).

Đợi deploy rồi kiểm tra:

| Kiểm tra | Kết quả đúng |
|---|---|
| `GET /` | 200, HTML có `g_id_signin` |
| `GET /dashboard` (không cookie) | 302 → `/?error=login` |
| `GET /api/tables` | 401 |
| `GET /api/auth/me` | `{"authRequired":true,"user":null}` |

## Checklist trước khi lên production

- [ ] `npm test` xanh
- [ ] Đã test trên staging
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

## Lệnh kiểm tra nhanh

```bash
# trạng thái git
git status -sb

# test
npm test

# kiểm tra app đọc được Sheet + nhận diện bảng
npm run check

# đặt cột NGÀY hiện ngày + giờ
npm run format-dates

# đổi cột ngày dropdown -> TEXT
npm run date-column-text -- --yes
```
