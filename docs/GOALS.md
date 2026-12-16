# Mục tiêu chi tiêu (4 loại)

Trang `/stats` có card **“🎯 Mục tiêu của bạn”**. Khách có thể tự thêm/sửa/xoá
mục tiêu ngay trong app. Mặc định **chỉ owner/admin** được sửa; member chỉ xem.

## 4 loại mục tiêu

| Loại | Câu hỏi | Cách tính |
|---|---|---|
| `tiet_kiem` | Tháng này để dành bao nhiêu? | Tổng thu nhập (cả bảng, không trừ chi) |
| `chi_tieu` | Tháng này chi tối đa bao nhiêu? | Chi tiêu |
| `thu_nhap` | Tháng này kiếm bao nhiêu? | Tổng thu nhập (cả bảng) |
| `nhom` | Nhóm này chi tối đa bao nhiêu? | Chi tiêu khớp nhóm |

- Mỗi tháng có thể có **nhiều mục tiêu**.
- Mỗi mục tiêu chọn **cả tháng** hoặc **khoảng ngày A–B** trong tháng.
- Tháng chưa có mục tiêu → hiện “Chưa có mục tiêu cho tháng này.”

## Copy mục tiêu tháng trước

- Nút **“Copy mục tiêu tháng trước”** nằm dưới danh sách mục tiêu.
- Copy loại, số tiền, nhóm, tên; dời kỳ sang tháng đang xem
  (ngày được kẹp theo cuối tháng, vd 31/1 → 28/2).
- Mục tiêu đã có **y hệt** (loại + kỳ + số tiền + nhóm + tên) sẽ được bỏ qua.
- Chỉ owner/admin thấy nút này.

## Lưu ở đâu?

Tab `MỤC TIÊU` (app tự tạo lần đầu lưu):

```
ID | Loại | Kỳ | Từ ngày | Đến ngày | Đích | Nhóm | Tên mục tiêu | Cập nhật lúc | Người cập nhật
```

- Tab này là **chỉ đọc** với luồng ghi chi tiêu (không bị nhận diện thành bảng chi).
- Xoá mục tiêu = **xoá mềm**: clear giá trị A–J (kể cả ID), **không xoá dòng**.
  Dòng trống được tái dùng khi lưu mục tiêu mới nên tab không phình.
- Không đụng `THÁNG 12` hay bất kỳ bảng dữ liệu nào.

## Nhóm chi tiêu

Mục tiêu `nhom` chọn từ nhóm gợi ý:

- Ăn uống, Xăng xe, Mua sắm, Nhà cửa, Sức khoẻ, Giải trí.
- Hoặc nhập tên nhóm riêng.

Cách khớp: bỏ dấu, so khớp **theo từ** với cột `Nội dung` (tránh “an” khớp trong “xang”).

## Thu nhập

Mục tiêu `tiet_kiem` và `thu_nhap` lấy **tổng cả bảng thu nhập** trong tab
(`TỔNG THU CHẠY SHIP`, cột `Thu nhập (thực tế)`) — **không lọc theo ngày**,
vì bảng nằm trong tab tháng và có thể có dòng ghi ngày của tuần trước
(vd `21-22/11` vẫn là thu của kỳ này).

- `tiet_kiem` **không trừ chi tiêu** — chỉ so tổng thu với mục tiêu.
- Hiển thị 2 dòng: `Đã có X / Y (Z%)` và
  `Còn thiếu N · còn M tuần/ngày nữa (đến dd/mm/yyyy)`.
- `daysLeft` tính theo giờ VN từ ngày kết thúc của mục tiêu; đã qua ngày
  kết thúc thì không hiện thời gian.
- Nếu tab chưa có bảng thu nhập, app ghi chú “chưa có dữ liệu thu nhập”.

## Phân quyền

- Mặc định (không set env): chỉ `owner` hoặc role `admin` được sửa mục tiêu.
- `GOALS_EDIT_OPEN=true`: mở cho mọi người đã đăng nhập — **chỉ dùng khi test**.
- Thành viên khác vẫn xem được mục tiêu, chỉ ẩn nút Sửa/Xoá/Thêm.
- API trả `403` nếu member gọi thẳng `POST /api/goals`.

## Sự cố đã gặp

- Google Sheets `values.append` có thể ghi lệch sang cột **I–R** nếu tab có
  dòng trống giữa header và dữ liệu. `saveGoal` đã chuyển sang `values.update`
  đúng dòng A–J để tránh lỗi này.
- Nếu dữ liệu cũ bị lệch: `npm run fix:goals` (xem trước) rồi
  `npm run fix:goals -- --yes` để chuẩn hoá về A–J.

## Kiểm tra

```bash
npm test
npm run check:size
```

Test liên quan: `test/goals.test.js`, `test/routes-goals.test.js`.
