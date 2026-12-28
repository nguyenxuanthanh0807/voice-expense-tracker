# AGENTS.md

## Project Overview

**Voice Expense Tracker** — web app ghi thu chi bằng giọng nói tiếng Việt, ghi thẳng vào
Google Sheets. Node/Express chạy trên Vercel; trình duyệt lo thu âm (Web Speech /
MediaRecorder). Không có database: Sheet là nguồn dữ liệu, session nằm trong cookie ký HMAC.

## Repository Structure

```
server.js                 # tạo app, middleware, mount routes, start, export helper
api/index.js              # entry cho Vercel
src/
  config.js               # env, hằng số, màu, tên tab hệ thống
  time.js                 # ngày giờ VN (mọi nơi phải dùng)
  tables.js               # dò bảng + dựng dòng cần ghi (hàm thuần)
  stats.js                # thống kê tháng (hàm thuần, CHỈ ĐỌC)
  stats-scope.js          # gộp các bảng TỔNG CHI TUẦN thành tổng tháng
  table-totals.js         # dòng TỔNG + cột "Ai Chi" của bảng lịch sử (hàm thuần)
  insights.js             # gợi ý chi tiêu bằng rule (hàm thuần, CHỈ ĐỌC)
  goals.js  goals-store.js # 4 loại mục tiêu + đọc/ghi tab MỤC TIÊU
  ai-advice.js            # lớp AI tuỳ chọn (tắt mặc định, chỉ diễn giải)
  sheets-client.js        # Service Account, retry, cache metadata
  writer.js               # tìm dòng trống, ghi giá trị, copy công thức
  format.js               # tô màu highlight, định dạng ngày
  undo.js                 # token hoàn tác (HMAC, 5 phút)
  users.js  log.js        # tab "Người Dùng" / "NHẬT KÝ"
  auth.js                 # session, đăng nhập Google, requireLogin
  stt.js                  # Cloudflare Whisper turbo (language vi) + giới hạn 30 lần/giờ
  retry.js  lock.js  security.js
  rate-limit.js           # giới hạn số lần gọi (in-memory, best-effort)
  routes/                 # pages, auth, api, stt, advice, goals, payer
views/                    # EJS: welcome, dashboard, stats
public/                   # parser.js, recognition.js, ui-*.js, stats-*.js, sw.js, icons
shared/                   # module thuần dùng chung server + browser (week.js, format.js, parser-dict.js, parser-amount.js)
scripts/                  # check, explain, audit, E2E, migrate...
test/                     # node:test
test-support/             # Sheets giả (in-memory) + fixtures cho test route
docs/                     # ARCHITECTURE, FLOWS, SHEET-MODEL, ONBOARDING, RELEASE, AI-ADVICE, GOALS, TROUBLESHOOTING
```

## Commands

```bash
npm start                  # chạy local (http://localhost:3000)
npm test                   # unit test (không cần mạng)
npm run test:coverage      # đo độ phủ (Node built-in, không cần cài thêm)
npm run check              # dry-run: đọc Sheet, in bảng + dòng sẽ ghi (KHÔNG ghi)
npm run check -- --sheet "THÁNG 1-2027"  # chỉ kiểm tra 1 tab
npm run explain -- --sheet "THÁNG 12"   # giải thích cột ngày/tiền/ghi chú
npm run month:check -- --sheet "THÁNG 1-2027"   # kiểm tra tab tháng mới (chỉ đọc)
npm run check:week-mismatch                     # rà dòng lệch tuần trong các tab tháng (chỉ đọc)
npm run audit-formulas -- --sheet "THÁNG 1-2027"  # rà 1 tab (mặc định rà tất cả)
npm run check:size         # mỗi file <= 350 dòng
npm run check:slop         # deslop-please: cấu trúc module + test dùng đồng hồ thật (cần cài deslop-please, chạy local)
npm run e2e -- --yes       # E2E trên tab test (ghi + hoàn tác + công thức)
npm run fix-black-rows     # xem trước dòng bị tô đen
npm run clean:data         # xem trước dòng rác NHẬT KÝ / MỤC TIÊU
npm run create:trip -- --name "ĐÀ LẠT"   # xem trước tab du lịch
npm run create:trip -- --name "ĐÀ LẠT" --yes   # tạo tab du lịch + tổng kết
npm run fix:goals          # chuẩn hoá tab MỤC TIÊU về cột A–J
npm run fix:travel-sign    # xem trước: đảo dấu Chênh lệch (=C-B → =B-C) ở tab TỔNG KẾT
npm run add-travel-plan -- --sheet "TỔNG KẾT ĐÀ LẠT"        # xem trước bảng KẾ HOẠCH CHI TIẾT
npm run add-travel-plan -- --sheet "TỔNG KẾT ĐÀ LẠT" --yes  # thêm bảng KẾ HOẠCH CHI TIẾT
npm run backup:tab -- --sheet "THÁNG 12" --yes   # backup tab + JSON trước khi sửa
npm run backup:all         # dump values+formulas tất cả tab dữ liệu ra backups/ (CHỈ ĐỌC Sheet)
npm run health             # kiểm tra cấu trúc tất cả tab dữ liệu (CHỈ ĐỌC)
npm run new-month -- --from "THÁNG 12" --to "THÁNG 1-2027"   # xem trước tab tháng mới
npm run new-month -- --from "THÁNG 12" --to "THÁNG 1-2027" --yes   # tạo tab tháng mới
npm run fix:week-labels -- --sheet "THÁNG 1-2027"   # xem trước nhãn TUẦN 02..04
npm run fix:week-labels -- --sheet "THÁNG 1-2027" --yes   # cập nhật nhãn tuần
npm run add-week-table -- --sheet "THÁNG 1-2027" --yes    # thêm bảng TUẦN 05
npm run sync-month-format -- --from "THÁNG 1-2027" --yes # lấy tháng 1 làm mẫu tạo lại 12 tháng
```

## OpenCode

Cấu hình ở `.opencode/` (không commit secret; chỉ commit config + command + skill).

- `/verify` — `npm test` + `npm run check:size` + `npm run check` (chỉ đọc).
- `/review` — review diff hiện tại bằng subagent `reviewer` (read-only, không sửa file).
- `/fix` — tái hiện lỗi bằng test fail trước, rồi mới sửa.
- `/explain` — giải thích một module (agent `plan`, chỉ đọc).
- `/deploy` — deploy staging; production chỉ khi yêu cầu rõ ràng.
- `/sheet-check` — kiểm tra Sheet chỉ đọc (`check:all` + `check:week-mismatch` tham khảo).
- Subagent `reviewer`: chỉ đọc + `git diff|status|log|show`, không chạy lệnh ghi.
- Permissions: `rm`, `*--yes*`, `git clean/reset --hard/restore/checkout --`, `git push` sẽ hỏi lại.
- Plugin `sheet-guard` (`.opencode/plugins/sheet-guard.js`): chèn cảnh báo trước lệnh shell có thể ghi Google Sheet thật.

### Skill đã cài (`.opencode/skills/`, nguồn ghi trong `SOURCE.md`)

- `ponytail` — mặc định khi viết/sửa code: thang 7 bậc, thay đổi nhỏ nhất đủ đúng, không cắt validation/security/a11y.
- `planning-and-task-breakdown`, `writing-plans` — chia việc lớn thành task nhỏ có tiêu chí nghiệm thu.
- `test-driven-development` — test fail trước (đỏ) → sửa tối thiểu → xanh; giữ test nhỏ cho logic có nhánh/tiền/parser.
- `systematic-debugging`, `debugging-and-error-recovery` — tìm root cause 4 bước trước khi sửa.
- `code-review-and-quality`, `receiving-code-review` — review 5 trục trước merge; phản hồi review có kiểm chứng.
- `security-and-hardening` — rà OWASP/input/auth/session/Sheet khi đụng vùng nhạy cảm.
- `code-simplification` — refactor giữ nguyên hành vi, giảm độ phức tạp.
- `verification-before-completion` — chạy lệnh verify và dẫn chứng trước khi báo xong.
- `ui-ux-pro-max` (+ `ui-styling`, `design-system`, `design`, `brand`, `banner-design`, `slides`) — design system, màu/font, checklist UX/a11y khi làm giao diện. Script Python (chỉ stdlib): máy này không có `python` trên PATH, chạy bằng `uv run --python 3.12 python .opencode/skills/ui-ux-pro-max/scripts/search.py ...`.
- `graphify` — knowledge graph codebase local (`graphify-out/`, không commit): hỏi kiến trúc bằng `graphify query`, `path`, `explain`, `callers`, `outline`; sau khi sửa code chạy `graphify update .`. Cài bằng `uv tool install graphifyy --python 3.12`.
- `sheet-ops` — quy trình an toàn khi đụng Google Sheet (luật tuần/tháng, backup, cấm xoá dòng, lệnh kiểm tra).
- `voice-stt` — pipeline nhận giọng nói (Web Speech/Whisper, tiền xử lý audio, prompt, parser, checklist test tay).
- `skill-creator` — tạo/cải thiện skill theo chuẩn (nguồn `anthropics/skills`, Apache-2.0).

## Workflow

1. Sửa code trên nhánh `staging` (hoặc `feat/*` ngắn hạn rồi merge vào `staging`).
2. `npm test` + `npm run check` + `npm run check:size` + `npm run check:assets` phải xanh.
3. Push `staging` → Vercel deploy **Preview** (staging); đợi CI `Test (Node 22.x)` xanh.
4. Test trên staging; **chỉ deploy production khi được yêu cầu rõ**.
5. Production: bump version + commit `chore(release)` → `git push origin staging:master`
   (fast-forward, chỉ khi CI xanh) → Vercel deploy Production → kiểm `sw.js`/asset mới →
   `git tag v1.x.0 && git push origin v1.x.0`.

## Giải thích khi sửa code (để anh học)

- Trước khi sửa: liệt kê 1–3 dòng — file/hàm sẽ đụng + mục đích.
- Trong khi sửa: sau mỗi nhóm thay đổi, nói rõ file nào, hàm/dòng nào,
  trước → sau, vì sao — tiếng Việt dễ hiểu, không dán cả file.
- Kết thúc: bảng `File | Sửa gì | Lý do` + 1–2 gợi ý chỗ nên đọc thêm.
- Ưu tiên ví dụ bằng số liệu thật (vd "Tuần 2 = 468.000 đ").
- Ngắn gọn: mỗi ý 1–2 câu, tránh thuật ngữ khó.

## Branching

| Nhánh | Dùng khi |
|---|---|
| `staging` | Mặc định: docs, fix nhỏ (< 3 commit), việc xong trong ngày |
| `feat/<ten>` | Feature nhiều commit/file, việc **có ghi dữ liệu** (sửa/xoá dòng), cần test Preview riêng |
| `chore/<ten>` | Refactor/lint/format toàn repo |
| `master` | Production — chỉ nhận `git push origin staging:master` + tag |

```bash
git switch staging && git pull --ff-only
git switch -c feat/<ten>
# code + npm test + npm run check + npm run check:size
git push -u origin feat/<ten>        # không tạo Preview (xem ghi chú dưới)
git switch staging
git merge --no-ff feat/<ten>
git push                             # Preview cho staging
git branch -d feat/<ten>
git push origin --delete feat/<ten>
```

- Giữ tối đa **1–2 nhánh sống**, merge trong vài ngày để tránh lệch `staging`.
- Không push thẳng `master`; không rewrite lịch sử đã push.
- Line-ending đã chuẩn hoá bằng `.gitattributes` (repo lưu LF).
- **Preview chỉ tạo cho `staging` + `master`** (`git.deploymentEnabled` trong `vercel.json`).
  Nhánh `feat/*` không tự deploy — muốn test riêng thì tạm thêm `"feat/<ten>": true`,
  test xong đổi lại; hoặc merge vào `staging` để test.

## Environments

| | Staging | Production |
|---|---|---|
| Nhánh | `staging` | `master` |
| URL | https://voice-expense-tracker-git-staging-voice-expense.vercel.app | https://voice-expense-tracker-murex.vercel.app |
| Tab dữ liệu | `Bản sao của THÁNG 12` (gid `470002712`) | `THÁNG 12` (gid `1194278633`) |

Chi tiết deploy: `.opencode/skills/deploy-voice-expense/SKILL.md` và `DEPLOY.md`.

## Important Rules

### Không được
- Ghi thử / xoá dòng / đổi cấu trúc trên tab `THÁNG 12` (dữ liệu thật). Mọi test dùng tab `Bản sao`.
- Ghi vào tab chỉ đọc (`TỔNG KẾT`, `Câu trả lời biểu mẫu *`) — app đã chặn ở `src/sheet-tabs.js`, không bỏ chặn.
- **Xoá dòng** trong Sheet — làm công thức tham chiếu bị `#REF!`. Muốn bỏ dữ liệu thì xoá **giá trị** các ô.
- Commit `.env`, `credentials.json` (đã gitignore).
- Tự ý deploy production khi chưa được yêu cầu.
- Gửi `backgroundColor: {}` để xoá màu — Sheets hiểu là **đen**; dùng `NO_FILL_COLOR`.
- Thêm/chèn dòng vào Sheet mà làm mất định dạng (màu nền, font, cỡ chữ, căn lề, border,
  number format, checkbox/dropdown, công thức).
- **Chặn / bắt confirm / tự đổi tuần khách đã chọn tay** (khách đã phàn nàn): khách chọn
  bảng/tuần nào ở ô "Bảng dữ liệu trong sheet" thì ghi đúng bảng đó; nếu ngày lệch tuần
  chỉ **nhắc nhở** (dòng preview + toast sau khi ghi), không popup chặn, không tự nhảy tuần
  khi đổi ngày. Giữ 2 test xanh: `test/ui-form.test.js` (bindDatePreview) và
  `test/ui-submit-week.test.js`.

### Nên
- **Thêm/chèn dòng phải giữ nguyên định dạng** (áp dụng cho code, script và mọi AI sửa Sheet):
  - Dùng `insertDimension` với `inheritFromBefore: true` (hoặc `false` **chỉ khi** style lại
    toàn bộ khối vừa chèn — vd khối KẾ HOẠCH CHI TIẾT ở `scripts/add-travel-plan.js`).
  - Copy thêm `PASTE_FORMAT` + `PASTE_DATA_VALIDATION` từ **dòng dữ liệu mẫu sạch** (không
    phải dòng đang tô vàng highlight) sang dòng mới: `src/writer-copy.js` →
    `findFormatTemplate`, `copyFormatFromRow`.
  - Bỏ highlight thì **khôi phục màu nền gốc** (theo dòng mẫu, `rememberTemplateBg` trong
    `src/format.js`), không ghi đè trắng `NO_FILL_COLOR`.
  - Luôn thử trên tab `Bản sao của THÁNG 12` trước.
- Trước khi sửa dữ liệu/công thức trên tab thật: chạy `npm run backup:tab -- --sheet "THÁNG 12" --yes`
  (tạo tab `TỔNG KẾT BACKUP …` + JSON trong `backups/`, đã gitignore) và/hoặc File → Make a copy.
- Hàm thuần (không I/O) đặt ở `tables.js` / `time.js` để test không cần credentials.
- Mọi ngày giờ dùng `src/time.js` (giờ VN), không dùng `new Date()` rải rác.
- Mỗi file ≤ 350 dòng (`npm run check:size` chặn trong CI). Với `public/js`, `views`,
  `test`: file đã vượt nằm trong `DEBT` của `scripts/check-file-size.js` — chỉ được giảm
  hoặc giữ nguyên, tách bớt thì hạ trần (hoặc xoá khi về ≤ 350); file mới phải ≤ 350.
- Refactor ≠ fix: commit refactor không đổi hành vi; sửa lỗi là commit riêng.
- Commit theo `feat|fix|refactor|docs|test|chore(scope): mô tả`.
- Sau mỗi deploy production: `git tag v1.x.0 && git push origin --tags`.

## Key Behaviours (dễ làm hỏng)

- App ghi **NGÀY, Nội dung, Tiền chi**; các cột còn lại là công thức của Sheet.
- Chèn dòng mới (`mode: 'insert'`): app copy **format + data validation** từ dòng dữ liệu
  mẫu sạch (bỏ qua dòng đang tô vàng) → giữ màu nền, font, border, định dạng số,
  checkbox/dropdown; khi bỏ highlight thì khôi phục màu nền gốc, không ghi trắng.
- Mỗi tab tháng có các bảng `TỔNG CHI TUẦN 01..` theo tuần **Thứ 2 → Chủ nhật**:
  tuần thuộc **tháng của Chủ nhật** (tuần chứa mùng 1 thuộc tháng đó). Vd `21/12-27/12`
  chốt tháng 12; `28/12-03/01` là **Tuần 01 tháng 1** (ghi vào tab `THÁNG 1-2027`);
  `29–31/03` → Tuần 01 tháng 4; `26–30/04` → Tuần 01 tháng 5. Mỗi tháng có **4–5 tuần**
  (không còn 6 tuần); bảng tuần thừa trong tab cũ để trống / `DỰ PHÒNG` (không xoá dòng).
  Dữ liệu ghi vào tab của **tháng tuần**, không theo tháng của ngày ghi — không ghi trùng.
  App **tự chọn bảng tuần theo ngày ghi** (cả client và server), **trừ khi** khách tự
  chọn bảng/tuần ở ô "Bảng dữ liệu trong sheet" của form ghi (`?picked=1` → client gửi
  `tableManual: true`) — khi đó ghi đúng bảng đã chọn, chỉ **nhắc nhở** "⚠️ ngày … thuộc
  Tuần … (vẫn ghi vào bảng đang chọn)" nếu ngày lệch tuần, **không chặn/confirm**; đổi
  ngày vẫn giữ bảng đã chọn, ghi xong mới bỏ `picked` (quay lại tự chọn tuần theo ngày).
  Ô chọn ở phần lịch sử chỉ để xem, không ép bảng ghi. Nhãn tuần trên app luôn kèm
  khoảng ngày (`Tuần 03 · 14/12-20/12`) tính theo tháng của tab.
- Ghi cho **tháng khác** (tab tương lai/tháng cũ): ngày mặc định **theo tháng của tab**
  (hôm nay 15/12 mở `THÁNG 3-2027` → `15/3/2027`); thiếu năm suy theo tháng của tab
  (gõ `28/12` trong `THÁNG 1-2027` → `28/12/2026`); tuần tự chọn theo ngày.
  Tổng tháng tính theo **tháng của tuần** (tuần chứa mùng 1), không theo tên tab.
  Xem `docs/MONTH-ROLLOVER.md`.
- Qua tháng mới: production tự mở tab `THÁNG M-YYYY` của **tháng hiện tại theo tuần**
  (từ Thứ 2 tuần chứa mùng 1 tháng sau, vd 28/12/2026 → mở `THÁNG 1-2027`) khi
  tab pin `SHEET_GID` cũng là tab tháng; tab staging `Bản sao của …` luôn giữ pin.
  Ghi lệch tháng trả 409 `monthMismatch` (app hỏi xác nhận). Xem `docs/MONTH-ROLLOVER.md`.
  Tắt auto bằng `AUTO_MONTH_TAB=0`.
- Bảng có `Ai chi` + `Tiền chi` cũng là bảng chi (dùng cho tab du lịch).
- Bảng có cột `Nhóm`: app chọn nhóm khi ghi; đổi nhóm qua `POST /api/set-category` (chỉ 1 ô).
- Chọn bảng khi ghi: chỉ tự đổi bảng khi câu nói có từ khoá thu nhập (`typeSource: 'keyword'`)
  hoặc người dùng bấm `💰 Thu nhập` / `💸 Chi phí`. Câu không rõ loại → ghi vào **bảng đang chọn**
  (trước đây tự nhảy sang `TỔNG CHI TUẦN 01`). Client gửi `type` theo `data-kind` của bảng đang chọn;
  form luôn hiện "Sẽ ghi vào: …" (`public/js/ui-table.js`: `autoSelectTable`, `updateTargetPreview`;
  `public/js/ui-form.js`: `forcedType`).
- Tổng kết du lịch: cảnh báo `N khoản chưa phân nhóm` + bảng `CHƯA PHÂN NHÓM` (QUERY); app tô cam dòng chưa chọn Nhóm.
- Tab `TỔNG KẾT <tên>` có bảng **KẾ HOẠCH CHI TIẾT** (A:H) đặt **trước** `CHƯA PHÂN NHÓM`
  (`src/sheet-plan.js`): Dự kiến của bảng THEO NHÓM = `SUMIF` theo cột Nhóm của bảng này.
  Chuyến cũ thêm bằng `npm run add-travel-plan` (backup trước).
- Tab bắt đầu bằng `TỔNG KẾT` là **chỉ đọc** (app không ghi vào).
- Tab đang **ẩn** trong Google Sheets (`properties.hidden`) bị app bỏ qua: không hiện trong
  ô chọn Sheet, không tự chọn làm tab mặc định, gửi gid của tab ẩn → 400 (không ghi).
  Luật ở `src/sheet-meta.js` (`visibleSheets`, `findVisibleSheet`, `visibleGid`).
  Tab hệ thống (`Người Dùng`, `NHẬT KÝ`, `MỤC TIÊU`) **vẫn chạy nội bộ** khi bị ẩn.
  `npm run check` / `audit-formulas` bỏ qua tab ẩn, trừ khi chỉ định `--sheet`/`--gid`.
- Tab du lịch: `DU LỊCH <tên>` + `TỔNG KẾT <tên>`; tạo bằng `npm run create:trip`.
- Tạo sổ trong app: `POST /api/sheets` (owner/admin), mẫu `travel` / `blank`.
- Cột tiền trùng cột ngày (bảng "TIỀN CHI CỦA ANH") → `buildTable` tự tìm cột tiền khác.
- Không copy cột checkbox "Ai Chi" khi chèn dòng (tránh tự phân loại Anh/Em sai).
- Đọc lại dòng đích trước khi ghi (chống 2 request ghi trùng + không đè công thức).
- Chống ghi trùng: cùng nội dung + số tiền trong 2 phút → 409 (client xác nhận → gửi `force: true`).
- Hoàn tác (cả mode `insert`) chỉ **xoá giá trị ô**, KHÔNG xoá dòng.
- Nút **"Xoá nội dung dòng"** (icon thùng rác ở lịch sử, chỉ owner/admin) → `POST /api/clear-entry`:
  chỉ `values.batchClear` các cột app ghi (ngày, nội dung, tiền chi, Ai Chi, Nhóm), bỏ qua ô
  protected, **không gọi deleteDimension** (giữ dòng trống), khôi phục nền mẫu (`clearRowHighlight`),
  ghi NHẬT KÝ `xoá nội dung dòng`. Dùng để dọn dữ liệu test không làm hỏng công thức.
- Highlight dòng vừa ghi: tô liền hết cột của bảng (A–H), **kể cả ô protected nếu service account
  nằm trong `editors`** (hoặc `warningOnly`); sheet không cấp quyền cho SA thì vẫn bỏ ô đó.
  Không tô bảng tổng hợp bên phải (J–L). Xem `src/format.js` (`isLockedForEditor`, `protectionAllowsEditor`).
- Trang `/stats`, `GET /api/stats`, `GET /api/advice` **chỉ đọc** — không ghi/xoá/đổi gì trên Sheet.
- Lịch sử dashboard có **dòng TỔNG** + **checkbox "Ai Chi"**; tích/bỏ tích gọi
  `POST /api/set-payer` chỉ ghi **1 ô H** của dòng có sẵn (tích = Anh trả, bỏ tích = Em trả).
  Không thêm/xoá dòng, không đụng cột khác; dòng mới vẫn mặc định Em trả.
- Gợi ý chi tiêu: rule trong `src/insights.js` luôn chạy; AI trong `src/ai-advice.js` tắt mặc định (`AI_ADVICE_ENABLED`).
- Mục tiêu: `src/goals.js` + tab `MỤC TIÊU` (4 loại, nhiều mục tiêu/tháng); không ghi vào bảng chi tiêu.
  `tiet_kiem`/`thu_nhap` = **tổng cả bảng thu nhập** (không trừ chi); hiện `còn thiếu` + thời gian còn lại.
- Tổng tháng = cộng **tất cả bảng `TỔNG CHI TUẦN`** (01..05, kể cả Tuần 05 khi có);
  **không** cộng `TIỀN CHI CỦA ANH`.
- Sửa mục tiêu: mặc định chỉ owner/admin; `GOALS_EDIT_OPEN=true` chỉ khi cần test member.
- Cache values 10 giây (`invalidateValuesCache`) — phải xoá ngay sau khi ghi/hoàn tác.
- Đo tốc độ ghi: `WRITE_TIMING=1` → log `[write]` và trả `timings` trong response.
- Rate limit in-memory: ghi 20 lần/phút/người, đăng nhập 20 lần/15 phút/IP (best-effort mỗi instance).

- Nút sửa (bút chì) luôn hiện cạnh nút thùng rác cho owner/admin; owner/admin sửa được mọi dòng,
  member/editor chỉ sửa trong 30 phút (`canEditRow` trong `src/entry-edit.js`).
- Chia sẻ theo sổ: cột F `Sổ được xem` của tab `Người Dùng` (gid cách nhau dấu phẩy; trống = tất cả,
  `-` = không sổ nào). `POST /api/share` / `POST /api/unshare` (owner/admin) + nút **Chia sẻ** trên
  dashboard. Mọi route có `sheetId` phải lọc qua `src/sheet-access.js` (owner/admin xem tất cả;
  member bị giới hạn chỉ thấy sổ được cấp, gid khác trả 403).

## Security Notes

- Bắt buộc env khi chạy thật: `SESSION_SECRET`, `UNDO_SECRET`, `OWNER_EMAIL`, `GOOGLE_CLIENT_ID`,
  `SPREADSHEET_ID`, `SHEET_GID`, `GOOGLE_SERVICE_ACCOUNT_JSON`. Thiếu → app từ chối khởi động.
- CSP đang chặn thật (`src/security.js`); cần thêm nguồn ngoài thì sửa đúng directive.
- STT phía server là **tuỳ chọn**: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`.
  Thiếu → `/api/transcribe` trả 501, client dùng Web Speech.
- Không commit PII / token / key vào repo.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
