# ✅ Tự động điền số tiền khi phê duyệt

App ghi dòng mới chỉ có **NGÀY + GHI CHÚ** (số tiền nằm trong ghi chú), các cột tiền để trống.
Khi bạn chọn **Anh** hoặc **Em** ở cột `Đã phê duyệt`, script sẽ tự đọc số tiền từ ghi chú và điền vào cột tương ứng.

```
Trước khi phê duyệt:
   NGÀY          | Chi phí (em trả) | Chi phí (anh trả) | ... | Đã phê duyệt | Ghi chú
   03/12/2026    |       (trống)    |       (trống)     |     |   (trống)    | Bánh 15.000

Sau khi chọn "Em" ở cột Đã phê duyệt:
   NGÀY          | Chi phí (em trả) | Chi phí (anh trả) | ... | Đã phê duyệt | Ghi chú
   03/12/2026    |      15.000 đ    |       (trống)     |     |      Em      | Bánh 15.000
```

## Cài đặt (1 lần, ~2 phút)

1. Mở Google Sheet → menu **Tiện ích mở rộng** (Extensions) → **Apps Script**
2. Xoá hết code mẫu trong ô soạn thảo
3. Mở file [`docs/apps-script/approve.gs`](apps-script/approve.gs) trong project, **copy toàn bộ** rồi dán vào
4. Bấm **Lưu** (Ctrl+S), đổi tên project thành `Phe duyet chi phi`
5. Đóng tab Apps Script, quay lại Sheet

Không cần bấm "Deploy" hay cấp quyền gì thêm — hàm `onEdit` tự chạy mỗi lần sửa Sheet.

## Cách hoạt động

| Bước | Chi tiết |
|---|---|
| 1 | Bạn chọn `Anh` / `Em` ở cột **Đã phê duyệt** |
| 2 | Script đọc nội dung cột **Ghi chú** của cùng dòng |
| 3 | Tách số tiền cuối cùng trong ghi chú (`15.000`, `15k`, `2tr5`, ...) |
| 4 | Ghi số đó vào cột `Chi phí (em trả)` hoặc `Chi phí (anh trả)` |

Ví dụ ghi chú được hiểu đúng:

| Ghi chú | Số tiền |
|---|---|
| `Bánh 15.000` | 15.000 |
| `cơm 15k — 15.000 đ` | 15.000 |
| `Alo 1234 50k` | 50.000 |
| `Ngày 03 tháng 12 50.000` | 50.000 |
| `trà sữa 30k` | 30.000 |
| `Bánh -15.000` | **-15.000** (số âm) |
| `âm 25k` | **-25.000** |
| `mì cay` | (không có số → bỏ qua) |

## An toàn

- Chỉ điền khi ô tiền đích **đang trống** (hoặc đang là `xx đ`) → **không ghi đè** số bạn đã nhập tay
- Nếu bạn đổi từ `Em` sang `Anh`, script chuyển số tiền sang cột kia và xoá cột cũ
- Ô còn lại đang có số khác → script **bỏ qua**, không làm mất dữ liệu
- Sau khi điền, script **xoá ô `Tiền chi`** để không bị tính 2 lần
- Chỉ áp dụng cho bảng có cột `Đã phê duyệt` + `Chi phí (em trả)` + `Chi phí (anh trả)`

## ⚠️ Bắt buộc: cột `Tiền chi` phải là kiểu số

Nếu cột `Tiền chi` đang để kiểu **TEXT**, Google sẽ lưu số tiền thành chuỗi → **không cộng được**.

Sửa: bấm vào tiêu đề cột `Tiền chi` → **Change type** → **Currency** (hoặc Number).

App sẽ cảnh báo ngay trên màn hình nếu phát hiện cột này là TEXT.

## Kiểm tra nhanh

1. Thêm 1 dòng thử: NGÀY = hôm nay, Ghi chú = `test 25k`, các cột tiền để trống
2. Chọn `Em` ở cột Đã phê duyệt
3. Cột `Chi phí (em trả)` phải hiện `25.000 đ`

## Không chạy? Kiểm tra

| Hiện tượng | Nguyên nhân |
|---|---|
| Không có gì xảy ra | Ghi chú không có số tiền |
| Không có gì xảy ra | Ô tiền đích đang có giá trị khác (không ghi đè) |
| Không có gì xảy ra | Script chưa lưu / dán thiếu phần đầu file |
| Báo lỗi khi mở Apps Script | Dán thiếu ngoặc — copy lại toàn bộ file |
| Điền sai số | Ghi chú có nhiều số, script lấy số **cuối cùng** — sửa lại ghi chú cho rõ |

## Lưu ý

Script chạy trên Google, không liên quan tới app. App chỉ chịu trách nhiệm ghi dòng mới.
Muốn tắt: xoá code trong Apps Script.
