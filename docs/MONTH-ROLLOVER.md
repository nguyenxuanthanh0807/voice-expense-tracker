# Qua tháng mới (rollover)

Mục tiêu: sang tháng 1 (và các tháng sau) vẫn ghi âm/ghi Sheet ổn định, không ghi
nhầm vào tab tháng cũ.

## Quy ước tên tab

- Tab tháng mới: **`THÁNG 1-2027`** (có năm). Tab cũ `THÁNG 12` vẫn dùng được.
- Tab staging/test: **`Bản sao của THÁNG 1-2027`** — không khớp quy ước `THÁNG ...`
  nên app luôn pin đúng tab này, không tự nhảy sang tab thật.

## App tự chọn tab thế nào?

- Tab pin (`SHEET_GID`) quyết định chế độ:
  - Pin là tab tháng (`THÁNG 12`, `THÁNG 12-2026`): app tự mở tab của **tháng hiện
    tại theo tuần** (tuần chứa mùng 1 thuộc tháng đó) khi tab đó tồn tại.
  - Pin không phải tab tháng (`Bản sao của …`, `DU LỊCH …`): app **giữ nguyên pin**.
- Hôm nay 14/12/2026 → production vẫn mở `THÁNG 12` (tuần `21/12-27/12` chốt tháng 12).
- Từ **28/12/2026** (tuần `28/12-03/01`) có `THÁNG 1-2027` → tự mở tab tháng 1;
  ngày `28–31/12` ghi vào `THÁNG 1-2027` · Tuần 01, tính vào tổng tháng 1.
- Pin sớm tháng sau (`THÁNG 1-2027`) → app giữ tháng 1, không kéo về tháng 12.
- Chưa tạo tab tháng mới → vẫn mở tab cũ + banner cảnh báo; ghi ngày lệch tháng
  sẽ bị **hỏi xác nhận** (409 `monthMismatch`).
- Tắt tự chọn: `AUTO_MONTH_TAB=0` (dùng đúng `SHEET_GID`).

## Ghi trước / ghi bù tháng khác (tab tương lai hoặc tháng cũ)

Mở đúng tab tháng muốn ghi (vd `THÁNG 3-2027` dù chưa tới tháng 3) — app vẫn ghi bình thường:

- **Ngày mặc định theo tháng của tab**: hôm nay 15/12/2026, mở `THÁNG 3-2027` mà không
  nói ngày → app điền `15/3/2027` (cùng ngày, kẹp theo số ngày của tháng; tháng 2 → 28).
- **Thiếu năm → suy theo tháng của tab**: "15/3" trong `THÁNG 3-2027` → `15/3/2027`;
  "28/12" trong `THÁNG 1-2027` → `28/12/2026` (tuần 1 tháng 1 bắt đầu từ 28/12).
  Ghi đủ năm thì tôn trọng năm khách ghi (`15/3/2026` vẫn là 2026).
- Bảng tuần tự chọn theo ngày: `15/3/2027` → `TUẦN 03` của tháng 3.
- Banner dashboard báo *"Đang mở THÁNG 3-2027 — khoản ghi vào đây sẽ tính cho Tháng 3/2027"*
  và chỉ đường về tab tháng hiện tại.
- **Tổng tháng tính theo tháng của TUẦN** (tuần chứa mùng 1), không theo tên tab:
  `28–31/12` thuộc tháng 1/2027 nên tính vào tổng tháng 1 (không vào tháng 12). Cố ghi
  ngày tháng 12 (vd `21/12`) vào tab tháng 3 → app hỏi xác nhận; nếu vẫn ghi, khoản đó
  **không** vào tổng tháng 3.
- Tab tháng đang **ẩn** trong Google Sheets không hiện trong ô chọn → unhide trước khi ghi.
  Nếu tab của tháng hiện tại đã có nhưng đang ẩn, dashboard báo rõ **"đang ẩn"** kèm nút
  **Bật tab THÁNG M-YYYY** (owner/admin, gọi `POST /api/unhide-month`) hoặc lệnh
  `npm run month:unhide -- --sheet "THÁNG M-YYYY" --yes` (không báo nhầm "Chưa có tab").
  Các tab tháng tương lai tạo sẵn để ẩn là bình thường — `npm run health` không cảnh báo.
- Ẩn tab tháng **hiện tại** = chốt sổ: app tự dùng tab tháng mới hơn đang hiện
  (vd ẩn `THÁNG 12`, mở `THÁNG 1-2027`); `/api/health` coi là OK (`closed: true`).

## Backup trước khi sửa tab thật

```bash
npm run backup:tab -- --sheet "THÁNG 12"          # xem trước
npm run backup:tab -- --sheet "THÁNG 12" --yes    # tạo tab backup + JSON
```

Tab backup tên `TỔNG KẾT BACKUP …` (app coi là chỉ đọc), JSON nằm trong
`backups/` (đã gitignore). Vẫn nên **File → Make a copy** toàn bộ file.

## Đồng bộ format từ 1 tab chuẩn

Khi sửa format ở một tab (vd khách sửa `THÁNG 1-2027`), lấy tab đó làm mẫu:

```bash
npm run sync-month-format -- --from "THÁNG 1-2027"          # xem trước
npm run sync-month-format -- --from "THÁNG 1-2027" --yes    # tạo lại 11 tab còn lại
```

Script backup JSON từng tab đích, xoá tab cũ, duplicate tab nguồn (giữ format,
merge, Table, công thức), rồi cập nhật nhãn tuần + dòng tiêu đề tuần theo tháng.

## Các bước đầu tháng

Cách nhanh (khuyến nghị, sau khi đã backup):

```bash
npm run new-month -- --from "THÁNG 12" --to "THÁNG 1-2027"          # xem trước
npm run new-month -- --from "THÁNG 12" --to "THÁNG 1-2027" --yes    # tạo
```

Script duplicate tab rồi chỉ xoá **giá trị** ở các cột app ghi; giữ công thức,
Table, checkbox, dòng tổng, định dạng. Nhãn `TUẦN 01..05` tự đổi theo tháng mới.

Tab cũ chỉ có 4 bảng tuần thì thêm bảng thứ 5 (copy block TUẦN 04, tạo Table, sửa công thức):

```bash
npm run add-week-table -- --sheet "THÁNG 12"          # xem trước
npm run add-week-table -- --sheet "THÁNG 12" --yes    # thêm
```

Nếu tab đã tạo trước đó mà nhãn còn tháng cũ:

```bash
npm run fix:week-labels -- --sheet "THÁNG 1-2027"          # xem trước
npm run fix:week-labels -- --sheet "THÁNG 1-2027" --yes    # cập nhật
```

Tab staging có tiền tố "Bản sao của" thì thêm `--month 2027-01`.

Cách thủ công:

1. Trong Google Sheets: chuột phải tab tháng trước → **Duplicate** → đổi tên
   `THÁNG 1-2027`.
2. Xoá **giá trị** ở các dòng dữ liệu (Ngày / Tiền chi / Nội dung / Ai Chi):
   - **KHÔNG xoá dòng**, không xoá cột công thức, không xoá dòng tổng.
   - Giữ nguyên công thức Anh/Em, checkbox, dòng tổng, format.
   - Có thể sửa nhãn tuần ở cột A cho đúng tháng (chỉ là chữ).
3. Chạy kiểm tra (chỉ đọc):

   ```bash
   npm run month:check -- --sheet "THÁNG 1-2027"
   ```

   Sửa các lỗi/cảnh báo quan trọng: thiếu bảng, cột tiền TEXT, còn dữ liệu tháng
   cũ, dòng trống chưa có công thức.
4. Mở app production: đầu tháng mới app tự vào `THÁNG 1-2027`.
5. Ghi thử 1 khoản, kiểm tra Sheet + bấm **Hoàn tác** để chắc luồng ghi ổn.
6. Trang **Thống kê** → bấm **Copy mục tiêu tháng trước** (đã hỗ trợ copy qua tab).
7. Cập nhật dòng tháng trong tab `TỔNG KẾT` (bảng này nhập tay, app không ghi).

## Staging / Preview

1. Copy tab tháng mới thành **`Bản sao của THÁNG 1-2027`**.
2. Vercel → Preview environment → sửa `SHEET_GID` = gid tab bản sao → **Redeploy**.
3. Vì tên có tiền tố "Bản sao của", app luôn pin tab này — test được tháng 1 ngay
   trong tháng 12, không đụng dữ liệu thật. **Không** đặt bản sao staging đúng tên
   `THÁNG 1-2027` (không có tiền tố), vì sang tháng sau app có thể tự nhảy sang tab
   thật. Nếu buộc phải pin tab thật, đặt `AUTO_MONTH_TAB=0` trên Preview.
4. Test: ghi đúng tháng, ghi lệch tháng (phải hiện hộp thoại xác nhận), hoàn tác,
   copy mục tiêu.

## Lưu ý

- Không xoá tab tháng cũ: tab pin (`SHEET_GID`) phải còn để app biết chế độ auto.
  Nếu tab pin bị xoá, app fallback sang tab tháng hiện tại (nếu có).
- Tên tab phải đúng `THÁNG <số>` hoặc `THÁNG <số>-<năm>` (cho phép `THÁNG 01`).
  Google Sheets **không cho dấu `/`** trong tên tab — dùng dấu `-`.
- Dữ liệu thật: chỉ thao tác trên tab `THÁNG …` production khi đã chắc; thử trước
  trên bản sao staging.
- `TỔNG KẾT` là bảng tổng hợp nhập tay — không tự cộng từ tab tháng.
