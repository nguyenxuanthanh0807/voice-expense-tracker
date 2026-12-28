# Cấu trúc Google Sheet

## 2 tab quan trọng

| Tab | gid | Vai trò |
|---|---|---|
| `THÁNG 12` | `1194278633` | **DỮ LIỆU THẬT** — không xoá dòng, không đổi cấu trúc khi chưa được duyệt |
| `Bản sao của THÁNG 12` | `470002712` | Tab test/staging — mọi thử nghiệm ghi vào đây |

Ngoài ra: `TỔNG KẾT`, `NHẬT KÝ`, `Người Dùng`, `Câu trả lời biểu mẫu 1`.

## Các bảng trong tab tháng

### 1. `TỔNG THU CHẠY SHIP`
Cột: `Tháng | Thu nhập (thực tế) | Thu nhập (dự kiến) | Chênh lệch | Tiền quỹ sau mỗi tuần | Trạng thái | Ghi chú`

- Cột A là chữ (tuần/tháng), kiểu **TEXT**.
- Công thức: `Chênh lệch = B - C`, `Tiền quỹ = E(dòng trên) + B`.

> **Tổng tháng** trên trang Thống kê = cộng các bảng `TỔNG CHI TUẦN 01..05`.
> Không cộng `TIỀN CHI CỦA ANH` (tránh đếm đôi) và không cộng `TỔNG KẾT`.
>
> **Thu – Chi – Lời/Lỗ** (`src/monthly-profit.js`, card trên `/stats`):
> Thu = tổng cột `Thu nhập (thực tế)` của **cả bảng** `TỔNG THU CHẠY SHIP`
> (không lọc ngày, giống Mục tiêu); Chi = tổng các bảng `TỔNG CHI TUẦN` theo
> ngày trong tháng; Lời/Lỗ = Thu − Chi. Chỉ tính khi tháng xem trùng tháng của tab.

### 2. `TỔNG CHI TUẦN 01..05`
Cột: `NGÀY | Chi phí (Anh trả) | Chi phí (Em trả) | Tiền ứng (quỹ) | Đã phê duyệt | Nội dung | Tiền chi | Ai Chi`

- **App ghi**: `NGÀY` (ngày + giờ), `Nội dung`, `Tiền chi`.
- **Công thức mỗi dòng**: `B = IF(H=TRUE; G; "0")`, `C = IF(H=FALSE; G; "0")`, `E = IF(H=TRUE;"Anh";"Em")`.
- **Dòng tổng** dùng structured reference: `=SUM(TỔNG_CHI_TUẦN_01[Chi phí (Anh trả)])` → tự mở rộng khi thêm dòng.
- `Ai Chi` (H) là **checkbox**: TRUE = Anh trả, FALSE = Em trả. App **không copy** cột này khi chèn dòng.
- **Bảng tuần Thứ 2 → Chủ nhật, tuần thuộc tháng của Chủ nhật** (tuần chứa mùng 1 thuộc
  tháng đó): vd `21/12-27/12` chốt tháng 12; `28/12-03/01` là Tuần 01 tháng 1; `29–31/03`
  → Tuần 01 tháng 4; `26–30/04` → Tuần 01 tháng 5. Mỗi tháng có **4–5 tuần**; tháng 4
  tuần (vd 2/2027) thì bảng thừa để nhãn `DỰ PHÒNG` (tab cũ có 5–6 bảng vẫn giữ nguyên,
  không xoá dòng). Dữ liệu ghi vào tab của **tháng tuần** (vd 28–31/12 → `THÁNG 1-2027`
  Tuần 01), nên dữ liệu không trùng giữa 2 tab.
- **Chọn tuần**: bình thường app tự chọn bảng tuần theo ngày ghi (client + server).
  Nếu khách **tự chọn bảng/tuần** ở ô "Bảng dữ liệu trong sheet" của form ghi thì app
  ghi đúng bảng đó (kèm nhắc "⚠️ ngày … thuộc Tuần …" khi ngày khác tuần đang chọn).
  Ô chọn ở phần lịch sử chỉ để **xem** + tích `Ai Chi`, không ép bảng ghi.
  Nhãn tuần trên app luôn hiện khoảng ngày (`Tuần 03 · 14/12-20/12`) tính theo tháng
  của tab, không phụ thuộc ô tiêu đề trong Sheet.
- Dashboard hiện **dòng TỔNG** dưới bảng lịch sử (tính bằng `src/table-totals.js`) và cho
  **tích `Ai Chi` ngay trên app** (`POST /api/set-payer`): chỉ ghi 1 ô H của dòng có sẵn,
  không thêm/xoá dòng. Tích = Anh trả, bỏ tích = Em trả.

### 3. `TIỀN CHI CỦA ANH`
Cột (tab test): `NGÀY | Chi phí (anh trả) | TIỀN CÒN LẠI | Ghi chú`

- Công thức số dư: `C = C(dòng trên) - B`, dòng đầu `= D(dòng TIỀN BAN ĐẦU) - B(dòng đầu)`.
  Hiện tại trên `THÁNG 12` là `= D55 - B58` (D55 = tiền ban đầu, B58 = khoản đầu tiên).
- ⚠️ Số dòng đổi mỗi khi chèn dòng → **đọc công thức thực tế trong Sheet**, đừng hardcode.
- ⚠️ Ở tab thật, cột A đang đặt tên `TIỀN CHI CỦA ANH` (không phải `NGÀY`).
  `buildTable` đã có guard: nếu cột tiền trùng cột ngày thì tìm cột tiền khác (`đã chi`).

### 4. `TỔNG KẾT`
Bảng tổng hợp tham chiếu các tuần; cột A có protected range (chỉ đọc).

## Dòng tên bảng + style tiêu đề

Mỗi bảng có thêm **1 dòng tên bảng** ngay TRÊN dòng tiêu đề, nằm **ngoài vùng Bảng**:

- Nền xám nhạt, chữ đậm 12pt, cao 24px; nội dung = tên Bảng (bỏ hậu tố `_2` của tab sao chép).
- Dòng tiêu đề của Bảng được tô nền + chữ trắng đậm **16pt**, dòng cao **44px**, wrap.
- **Lý do**: app Google Sheets trên Android vẽ tiêu đề của Bảng rất mờ, không hiện tên bảng
  và không có nút lọc → xem `docs/TROUBLESHOOTING.md`. Tô bằng **format ô thật** thì
  client nào cũng thấy.
- Dòng tên bảng **không** bị `detectTables` nhận thành bảng mới (không khớp từ khoá header);
  đã kiểm chứng bằng `npm run check` (6 Table = 6 bảng nhận diện).
- Chuẩn hoá / tái lập (idempotent, không bao giờ xoá dòng):

```bash
npm run sheet-headers -- --sheet="THÁNG 12"          # xem trước
npm run sheet-headers -- --sheet="THÁNG 12" --yes    # áp dụng
npm run sheet-headers -- --style-only                # chỉ style tiêu đề
```

Bố cục hiện tại (snapshot — **đọc vị trí theo metadata `tables`**, đừng hardcode):

| Tab | Dòng tên bảng | Dòng tiêu đề |
|---|---|---|
| `THÁNG 12` | 1, 14, 26, 41, 49, 56 | 2, 15, 27, 42, 50, 57 |
| `Bản sao của THÁNG 12` | 1, 17, 37, 46, 52, 59 | 2, 18, 38, 47, 53, 60 |


## Tab chỉ đọc

`TỔNG KẾT` và các tab `Câu trả lời biểu mẫu *` là **chỉ đọc**: app không nhận diện
bảng, không ghi chi tiêu, không thống kê. Thêm tab khác bằng env `READONLY_SHEETS`
(cách nhau dấu phẩy). Logic ở `src/sheet-tabs.js`.

## Tab hệ thống

### `Người Dùng`
`Email | Tên | Vai trò | Trạng thái | Ghi chú | Sổ được xem`
- Trạng thái chứa "tạm dừng" → mất quyền ngay.
- Email trong `OWNER_EMAIL` (env) luôn là owner, không thể tự khoá.
- Cột F `Sổ được xem`: danh sách gid cách nhau dấu phẩy (vd `1226073559,1528538788`).
  - Trống → xem tất cả sổ đang hiện (giữ tương thích user cũ).
  - `-` → không xem sổ nào (sau khi thu hồi hết).
  - Có gid → chỉ xem đúng các tab đó; owner/admin luôn xem tất cả.
  - App ghi cột F khi owner/admin bấm **Chia sẻ** / **Thu hồi** trên dashboard.

### `NHẬT KÝ`
`Thời gian | Email | Tên | Hành động | Tab | Bảng | Dòng | Ngày ghi | Nội dung | Số tiền | Chi tiết`
- Ghi mỗi lần ghi/hoàn tác/đăng nhập/từ chối.
- Dashboard dùng tab này để hiện "Người nhập" (ghép theo tab + bảng + ngày + nội dung).

## Nguyên tắc

1. **Không xoá dòng** trên tab thật: xoá dòng làm công thức tham chiếu bị `#REF!`.
   Muốn bỏ dữ liệu → xoá **giá trị** các ô, giữ dòng.
2. App **không ghi chi tiêu** vào tab hệ thống (`Người Dùng`, `NHẬT KÝ`) — bị chặn ở API;
   ngoại lệ duy nhất: owner/admin dùng **Chia sẻ / Thu hồi** để cập nhật cột F của `Người Dùng`.
3. Tab thật và tab test **cùng cấu trúc**; mọi thay đổi cấu trúc phải làm trên tab test trước.
4. Dòng tổng dùng structured reference → thêm dòng trong bảng là tổng tự cập nhật.
5. **Thêm/chèn dòng phải giữ nguyên định dạng**: dùng `insertDimension` với
   `inheritFromBefore: true`, copy `PASTE_FORMAT` + `PASTE_DATA_VALIDATION` từ dòng dữ liệu
   mẫu sạch (không phải dòng đang tô vàng highlight — xem `src/writer-copy.js`:
   `findFormatTemplate`, `copyFormatFromRow`), và khi bỏ highlight thì khôi phục màu nền gốc
   (`src/format.js`: `rememberTemplateBg`) thay vì ghi trắng. `inheritFromBefore: false` chỉ
   dùng khi style lại toàn bộ khối vừa chèn (vd `scripts/add-travel-plan.js`). Luôn thử trên
   tab `Bản sao của THÁNG 12` trước.
