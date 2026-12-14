# Tab du lịch (DU LỊCH ĐÀ LẠT)

Tab mới nằm trong file Sheet hiện tại, dùng được cả **app ghi giọng nói** và **Sheet ghi tay**.

## Cấu trúc

### Tab `DU LỊCH ĐÀ LẠT`

| Ngày | Nội dung | Tiền chi | Ai chi | Nhóm | Chi tiết |
|---|---|---|---|---|---|

- **Ngày/Nội dung/Tiền chi**: app tự ghi khi nói.
- **Ai chi**: checkbox — **tích = Anh trả, bỏ trống = Em trả**.
- **Nhóm**: chọn từ danh sách: Ăn uống, Di chuyển, Lưu trú, Vé & tour, Mua sắm, Y tế, Khác.
- **Chi tiết**: ghi chú thêm.

### Tab `TỔNG KẾT ĐÀ LẠT` (chỉ đọc với app)

- Ngày đi / ngày về: bấm vào ô để chỉnh.
- Quỹ chuyến đi: Anh góp, Em góp, Tổng quỹ.
- Ngân sách dự kiến, Đã chi, Còn lại, % đã dùng.
- **THEO NHÓM**: `Nhóm | Dự kiến | Thực tế | Chênh lệch | Kiểm tra`.
  - Cột **Dự kiến**: chị tự nhập.
  - Cột **Thực tế**: tự tính từ tab dữ liệu.
  - Cột **Chênh lệch** = **Dự kiến − Thực tế**: dương = còn dư, âm = vượt dự kiến.
    (vd dự kiến 300.000, thực tế 40.000 → `+260.000`; thực tế 310.000 → `-10.000`.)
  - Dòng **Tổng cộng**: tổng dự kiến, tổng thực tế (= Đã chi), chênh lệch.
  - Cột **Kiểm tra** báo `✓ Khớp` / `⚠ N khoản chưa phân nhóm (số tiền)` / `⚠ Dự kiến còn/vượt`.
- **KẾ HOẠCH CHI TIẾT** (A–H, nằm giữa THEO NGƯỜI và CHƯA PHÂN NHÓM):
  `Ngày | Giờ | Hoạt động | Địa điểm | Nhóm | Dự kiến | Ai trả | Ghi chú`.
  - Cột **Dự kiến** của bảng THEO NHÓM **không nhập tay nữa** mà là
    `=SUMIF(Nhóm)` trỏ vào bảng này — sửa plan là số dự kiến tự đổi.
  - Dòng **Tổng plan** cộng cả bảng; ô kiểm tra báo `✓ Đã cộng đủ vào THEO NHÓM`
    hoặc `⚠ Lệch …` khi có dòng chưa chọn Nhóm.
  - **Nhóm** lấy đúng danh sách của bảng THEO NHÓM, **Ai trả** chọn `Anh`/`Em` (dropdown).
  - Khối này phải đứng **trước** CHƯA PHÂN NHÓM vì `QUERY` ở đó tự tràn xuống dưới.
- **CHƯA PHÂN NHÓM**: bảng nhỏ liệt kê `Ngày | Nội dung | Số tiền` các khoản chưa chọn Nhóm.
- **THEO NGƯỜI**: Anh/Em theo **Thực tế**; dòng tổng check với **Đã chi**.
- Trên app, dòng chưa chọn Nhóm được tô cam.
- App **không ghi** vào tab này.

## Cách dùng

1. Mở link:
   `https://voice-expense-tracker-murex.vercel.app/dashboard?sheetId=1226073559`
2. Chọn bảng `Chi phí` nếu app chưa tự chọn.
3. Ghi bằng giọng nói như bình thường.
4. Tích **Ai chi** nếu Anh trả; bỏ trống là Em trả.
5. Chọn **Nhóm** sau khi ghi (app chưa tự phân nhóm).

## Chọn nhóm trên app

- Khi bảng có cột **Nhóm**, form nhập hiện thêm ô **Nhóm** để chọn trước khi ghi.
- Trong bảng **Lịch sử**, cột **Nhóm** là dropdown; đổi là ghi thẳng vào Sheet.
- Danh sách nhóm lấy theo mẫu du lịch: Ăn uống, Di chuyển, Lưu trú, Vé & tour, Mua sắm, Y tế, Khác.

## Lưu ý

- **Không đổi tên 2 tab** sau khi tạo: công thức tab tổng kết đang trỏ theo tên tab.
- **Không xoá dòng** trong tab dữ liệu; muốn bỏ dữ liệu thì xoá giá trị ô.
- Chuyến tạo **trước bản sửa dấu** (công thức `=C-B`) thì chạy `npm run fix:travel-sign`
  (xem trước) rồi `npm run fix:travel-sign -- --yes` (ghi) để đảo thành `=B-C`.
  Chỉ đổi cột **D Chênh lệch**, không đụng cột khác.
- Chuyến tạo **trước bản có bảng kế hoạch** thì chạy
  `npm run backup:tab -- --sheet "TỔNG KẾT <tên>" --yes` rồi
  `npm run add-travel-plan -- --sheet "TỔNG KẾT <tên>"` (xem trước) và `-- --yes` (ghi).
  Script chèn khối plan trước CHƯA PHÂN NHÓM, tạo dòng "mồi" giữ nguyên số dự kiến cũ,
  rồi đổi cột Dự kiến sang `SUMIF`; chạy lại lần 2 sẽ dừng (không ghi trùng).
- Thêm dòng tay: kéo ô checkbox `Ai chi` xuống để có checkbox cho dòng mới.
- App tự chèn dòng mới khi hết dòng trống; công thức tổng kết tự cập nhật.

## Tạo chuyến mới

**Trong app (owner/admin):**

1. Mở dashboard.
2. Bấm **“+ Tạo sổ”** cạnh ô chọn Sheet.
3. Chọn mẫu **Du lịch**, nhập tên chuyến (vd `ĐÀ NẴNG`).
4. App tạo 2 tab và tự chuyển sang tab mới.

Hoặc dùng script:

```bash
npm run create:trip -- --name "ĐÀ NẴNG"
npm run create:trip -- --name "ĐÀ NẴNG" --yes
```

Script in ra gid + link để gửi khách.
