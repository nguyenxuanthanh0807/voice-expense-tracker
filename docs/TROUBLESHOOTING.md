# Xử lý sự cố

Bảng tra nhanh: **triệu chứng → nguyên nhân → mở file nào**.

| Triệu chứng | Nguyên nhân thường gặp | Xử lý |
|---|---|---|
| **Dòng cũ bị tô đen** sau khi thêm khoản mới | Gửi `backgroundColor: {}` — Sheets hiểu là đen | `src/config.js` (`NO_FILL_COLOR`) + `npm run fix-black-rows -- --yes` để dọn |
| **Số tiền đè mất cột ngày** | Cột tiền trùng cột ngày (bảng có cột A tên "Tiền chi của anh") | `src/tables.js` — guard `amountCol === dateCol` |
| Toast báo **"xoá dòng undefined"** | UI chỉ đọc `deletedRow`, nhưng mode `fill` trả `clearedRow` | `public/js/ui-history.js` |
| Mở trang bị **500** với cookie lạ | `decodeURIComponent` ném lỗi khi cookie có `%` | `src/auth.js` (`parseCookies` bọc try/catch) |
| **Nút đăng nhập Google không hiện** | CSP chặn `accounts.google.com` / `gstatic` | `src/security.js` — kiểm tra CSP, tạm đổi sang Report-Only |
| **Không nhận ra bảng nào** | Tên cột không khớp từ khoá, hoặc bảng nằm ngoài A–J | `npm run explain -- --sheet "..."` → xem `src/tables.js` |
| **Dashboard báo "Bỏ qua N bảng ngoài vùng cột A–J"** | Table bắt đầu ở cột B trở đi hoặc kết thúc sau cột J; app chỉ đọc/ghi A–J nên không nhận để tránh ghi sai cột | Dời bảng về trong A–J, hoặc chấp nhận bỏ qua; `npm run check` in danh sách bảng bị bỏ qua |
| **Ghi vào tab hệ thống bị chặn** (400) | Chọn nhầm tab `Người Dùng`/`NHẬT KÝ` | Chọn tab tháng; `isSystemSheet` trong `src/sheet-tabs.js` |
| **Ghi vào `TỔNG KẾT` / tab biểu mẫu bị chặn** (400) | Tab chỉ đọc, tránh chèn dòng làm hỏng công thức | Chọn tab tháng; thêm/bớt tab qua env `READONLY_SHEETS` (`src/sheet-tabs.js`) |
| **Mọi người (trừ owner) bị 401 dù đã đăng nhập** | Tab `Người Dùng` bị đổi tên/thiếu — app chỉ đọc, **không tự tạo tab** (fail-closed) | Tạo lại tab đúng tên `Người Dùng` (Email, Tên, Vai trò, Trạng thái, Ghi chú) |
| **409 "Khoản này vừa được ghi"** | Chống ghi trùng: cùng nội dung + số tiền trong 2 phút | Bấm xác nhận trên app để ghi tiếp (gửi `force: true`), hoặc đổi nội dung/chờ 2 phút (`findRecentDuplicate`) |
| **409 "Tab ... là Tháng 12/2026, nhưng khoản đang ghi là Tháng 1/2027"** | Tab đang mở lệch tháng với ngày ghi (thường do chưa tạo/chọn tab tháng mới) | Chọn đúng tab tháng ở ô Sheet; hoặc xác nhận trên app để ghi bù vào tab cũ (`forceMonth`). Xem `docs/MONTH-ROLLOVER.md` |
| **Dashboard báo "Đang mở ... nhưng hôm nay là Tháng ..." / "Chưa có tab Tháng ..."** | App tự chọn tab tháng theo **tuần** (từ Thứ 2 tuần chứa mùng 1 tháng sau, vd 28/12 → tháng 1); tab tháng mới chưa tạo hoặc đang pin tab cũ | Copy tab tháng trước → đổi tên `THÁNG M-YYYY`, chạy `npm run month:check -- --sheet "THÁNG M-YYYY"`, rồi chọn tab mới. Hoặc tắt auto bằng `AUTO_MONTH_TAB=0` |
| **Dashboard báo tab tháng hiện tại "đang ẩn trong Google Sheets"** | Các tab `THÁNG M-YYYY` tạo sẵn thường để **ẩn**; app bỏ qua tab ẩn nên không tự mở | Bỏ ẩn (Unhide) tab đó, hoặc chạy `npm run month:unhide -- --sheet "THÁNG M-YYYY" --yes` (xem trước trước khi thêm `--yes`). Tab tháng tương lai ẩn có chủ đích không còn bị `npm run health` cảnh báo |
| **Chọn "Tuần 04" nhưng dòng vào "Tuần 03"** | Trước đây app luôn tự chọn tuần theo ngày ghi, ghi đè lựa chọn tay | Đã sửa: chọn bảng/tuần ở ô "Bảng dữ liệu trong sheet" (form ghi) thì ghi đúng bảng đó, chỉ nhắc "⚠️ ngày … thuộc Tuần … (vẫn ghi vào bảng đang chọn)" nếu lệch tuần, không hỏi confirm/chặn; đổi ngày vẫn giữ tuần đã chọn. Ô chọn ở phần lịch sử chỉ để xem. Nhãn tuần trên app hiện khoảng ngày (`Tuần 03 · 14/12-20/12`). `src/table-options.js` + `public/js/ui-table.js` |
| **Ghi vào tab tháng sau nhưng tổng tháng đó = 0** | Ngày ghi thuộc tháng khác (theo tuần chứa mùng 1), không phải tháng của tab | App đã tự lấy ngày theo tháng của tab (mở `THÁNG 3-2027` → `15/3/2027`; gõ "15/3" → 2027; gõ "28/12" trong `THÁNG 1-2027` → 28/12/2026). Nếu vẫn lệch, kiểm tra ô **Ngày** trước khi bấm Ghi. Xem `docs/MONTH-ROLLOVER.md` |
| **Ghi âm báo 413 / dữ liệu quá lớn** | Audio vượt 1MB (`express.raw` trong `src/routes/stt.js`) | Nói ngắn hơn (~30 giây) rồi thử lại |
| **429 "Bạn ghi quá nhanh"** | Giới hạn 20 lần ghi/phút/người (in-memory) | Chờ ~1 phút; giới hạn reset khi instance khởi động lại |
| **Vừa ghi xong nhưng danh sách chưa cập nhật** | Cache values 10 giây (`src/sheets-client.js`) | Ghi/hoàn tác tự xoá cache; chờ ~10s hoặc tải lại trang |
| **429 quota** khi chạy test | Google giới hạn lượt đọc/phút | Chờ ~1 phút; `src/retry.js` tự thử lại 3 lần |
| **Nhận diện giọng nói phía server không chạy** | Thiếu `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` → `/api/transcribe` trả 501 | Thêm 2 biến môi trường rồi restart; client tự fallback Web Speech |
| **Nói tiếng Việt nhưng ra tiếng Hàn/Nhật/Trung** | Model STT cũ (`@cf/openai/whisper`) tự đoán ngôn ngữ | Dùng `STT_MODEL=@cf/openai/whisper-large-v3-turbo` + `STT_LANGUAGE=vi` (mặc định mới), redeploy |
| **`#REF!` sau khi xoá dòng** | Xoá dòng làm công thức tham chiếu mất | Không xoá dòng; sửa công thức hoặc khôi phục từ bản sao |
| **Dòng tổng bị nhân đôi** | Chèn dòng ngay dưới dòng tổng, copy công thức dòng tổng | Xoá dòng trùng; kiểm tra `insertRowInTable` (`src/writer.js`) |
| **Hoàn tác báo "dòng đã thay đổi"** | Dòng bị sửa/dịch sau khi ghi | Xoá tay trong Sheet; token chỉ sống 5 phút |
| **App không khởi động trên Vercel** | Thiếu `SESSION_SECRET` / `UNDO_SECRET` / `OWNER_EMAIL` | Set env trong Vercel → redeploy (fail-fast báo rõ tên biến) |
| **Ngày bị lệch 1 ngày** | Dùng giờ máy thay vì giờ VN | `src/time.js`; client nhận `window.SERVER_DATES` |
| **Tổng không cập nhật sau khi thêm dòng** | Dòng mới nằm ngoài bảng (sau dòng tổng) | Kiểm tra `lastDataRow`/`endRow` bằng `npm run explain` |
| **Số dư quỹ theo tuần lệch** | Công thức cộng dồn trỏ sai dòng (vd `E9=E5+B9` thay vì `E8+B9`) — audit chỉ báo tham chiếu xuống nên không bắt | Soi cột cộng dồn: mỗi ô phải trỏ đúng dòng ngay trên; sửa bằng `values.update` đúng 1 ô |
| **Mic tự bật lại liên tục** | Vòng `onend` không backoff | `public/js/recognition.js` (`errorStreak`) |
| **Trang thống kê trống / biểu đồ không hiện** | Client còn cache JS cũ, hoặc thiếu `public/vendor/chart.umd.min.js` | Tăng `CACHE` trong `public/sw.js`; kiểm tra file vendor + Console trình duyệt |
| **Card “Gợi ý cho bạn” không có nhận xét AI** | `AI_ADVICE_ENABLED` chưa `true` hoặc thiếu `AI_API_KEY` | Xem `docs/AI-ADVICE.md`; gợi ý rule vẫn chạy bình thường |
| **Không lưu được mục tiêu** | Chưa có tab `MỤC TIÊU` / service account không có quyền ghi | App tự tạo tab lần đầu; kiểm tra quyền Editor của service account |
| **Mục tiêu không hiện ở tab khác** | Mục tiêu gắn với gid của tab đang đứng | Chọn đúng tab (staging/production) khi đặt mục tiêu; xem `docs/GOALS.md` |
| **Lưu mục tiêu thành công nhưng app không hiện** | Dòng bị ghi lệch sang cột I–R (Google append + dòng trống giữa header/dữ liệu) | Chạy `npm run fix:goals` (xem trước) rồi `-- --yes`; `saveGoal` đã chuyển sang update A–J |
| **App vẫn hiện tab đã ẩn trong Google Sheets** | Trước v1.30.1 app không đọc `properties.hidden`, nên mọi tab (kể cả tab ẩn/backup) đều vào ô chọn | Từ v1.30.1: `src/sheet-meta.js` lọc tab ẩn; tải lại app sau ~10s (cache metadata). Ghi bằng `sheetId` cũ của tab ẩn → 400 |
| **Voice ghi nhầm vào `TỔNG CHI TUẦN 01` dù đang mở bảng thu nhập** | Câu nói không có từ khoá thu nhập ("AHA 830k") → parser mặc định `expense`; trước đây app tự nhảy sang bảng chi phí đầu tiên | Từ v1.25: không có tín hiệu rõ thì ghi vào **bảng đang chọn**; bấm nút `💰 Thu nhập` để ép loại; form hiện "Sẽ ghi vào: …". Xem `public/js/ui-table.js` (`autoSelectTable`), `public/js/ui-form.js` (`forcedType`) và `typeSource` trong `public/js/parser.js` |
| **App điện thoại không thấy tiêu đề bảng / tên bảng** | Bản Android vẽ dòng tiêu đề của Bảng rất mờ (chữ trắng cỡ nhỏ trên nền màu) và không hiện nhãn tên bảng, nút lọc ▾ | `npm run sheet-headers -- --sheet="THÁNG 12" --yes` (tô nền + chữ 16pt + dòng 44px, chèn dòng tên bảng). Nhãn tên bảng và nút lọc là tính năng chỉ có trên web — không thêm được |
| **Mất mạng / tải lại trang giữa lúc ghi, sợ ghi trùng** | Form chỉ nằm trong bộ nhớ trình duyệt | Hiện tại: form + `clientRequestId` được lưu nháp (`localStorage`, hạn 7 ngày, theo tab đang mở). Reload sẽ hiện "Đã khôi phục bản nháp"; bấm gửi lại dùng đúng request id nên server không ghi thêm. Bấm "Huỷ" để xoá nháp |
| **Bấm tích `Ai Chi` / đổi `Nhóm` / tạo sổ mà nút quay mãi** | Mạng chậm, fetch không có timeout | Hiện tại: các thao tác nhỏ tự huỷ sau 15–30 giây và báo "Máy chủ phản hồi quá lâu. Kiểm tra mạng rồi thử lại." — không treo nút |
| **Dashboard trắng / báo lỗi đọc Sheet** | Lỗi mạng hoặc Google API tạm thời | Hiện tại: hiện thông báo tiếng Việt thân thiện + nút **Thử lại** (không lộ lỗi kỹ thuật) |
| **Sau deploy vẫn thấy giao diện cũ / bấm "Tải lại"** | Service Worker cache JS cũ | Hiện tại: SW chỉ cache response OK, bản mới hiện thanh "Có bản mới của app — Tải lại"; CI chạy `npm run check:assets` để bắt lệch `?v=` giữa views và `public/sw.js` |

## Công cụ chẩn đoán (đều chỉ đọc, trừ khi có `--yes`)

```bash
npm run check                              # bảng nhận diện + dòng sẽ ghi
npm run explain -- --sheet "THÁNG 12"      # giải thích cột được chọn
npm run month:check -- --sheet "THÁNG 1-2027"  # kiểm tra tab tháng mới (chỉ đọc)
npm run backup:tab -- --sheet "THÁNG 12" --yes  # backup tab + JSON trước khi sửa
npm run audit-formulas                     # rà công thức, ô lỗi, tham chiếu lạ
npm run fix-black-rows                     # xem trước dòng bị tô đen
npm run sheet-headers                      # xem trước tiêu đề bảng / dòng tên bảng
npm run e2e:write -- --yes                 # E2E ghi/hoàn tác trên tab test
npm run e2e:formulas -- --yes              # E2E công thức trên tab test
npm run check:assets                       # đối chiếu ?v= views với PRECACHE sw.js
npm run audit:data                         # dò dòng "Tiền ứng" > 0 nhưng "Tiền chi" = 0 (chỉ đọc)
npm run check:all                          # chạy tất cả kiểm tra chỉ đọc (assets, size, health, formulas, data)
npm run protect:ranges -- --sheet "THÁNG 1-2027"          # xem trước vùng bảo vệ
npm run protect:ranges -- --sheet "THÁNG 1-2027" --yes    # đặt vùng bảo vệ (cột công thức/tiêu đề/tổng)
npm run protect:ranges -- --all                            # xem trước mọi tab (tháng + du lịch + TỔNG KẾT)
npm run protect:ranges -- --all --yes                      # đặt vùng bảo vệ cho mọi tab còn thiếu
npm run archive:log -- --keep 1000         # xem trước archive NHẬT KÝ cũ
npm run cleanup:backups -- --keep 5        # xem trước tab backup cũ
npm run month:unhide -- --sheet "THÁNG 2-2027"            # xem trước bỏ ẩn tab tháng
```

Phân quyền khách/app/Sheet: xem [HUONG-DAN-PHAN-QUYEN.md](HUONG-DAN-PHAN-QUYEN.md).

## Khi cần rollback

1. Vercel → **Deployments** → bản production trước → `⋯` → **Instant Rollback** (~10 giây).
2. Hoặc `git revert <commit>` rồi push lại.
