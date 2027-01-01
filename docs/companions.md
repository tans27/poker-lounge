# Thêm nhân vật companion

Mỗi nhân vật gồm **một file PNG** và **một dòng khai báo**. Không cần sửa database hay giao diện: bảng chọn nhân vật tự hiện thêm.

## 1. Chuẩn bị ảnh

Một file PNG nền trong suốt, kích thước **960 x 752** (hoặc bội số, ví dụ 1920 x 1504), chia thành lưới 3 cột x 2 hàng. Mỗi ô 320 x 376 là một trạng thái, đúng thứ tự sau:

| | Cột 1 | Cột 2 | Cột 3 |
|---|---|---|---|
| **Hàng 1** | `idle`: bình thường | `win`: thắng ván | `lose`: thua ván |
| **Hàng 2** | `fold`: đã bỏ bài | `nervous`: đang all-in | `sleep`: đang vắng mặt |

Lưu ý khi vẽ:

- Chừa viền trống khoảng 15 px quanh mỗi ô. Hình chạm mép sẽ lem sang ô bên cạnh.
- Giữ khuôn mặt cùng vị trí và kích thước ở cả 6 ô, nếu không nhân vật sẽ giật khi đổi trạng thái.
- Trên điện thoại nhân vật chỉ cao khoảng 25 đến 45 px: nét to, biểu cảm rõ, ít chi tiết nhỏ.
- Nền phải trong suốt thật, không phải nền trắng.
- Nên mở [linh.png](../src/assets/companions/linh.png) làm mẫu.

## 2. Đặt file

Lưu vào `src/assets/companions/<id>.png`. `id` viết thường, không dấu, không khoảng trắng, ví dụ `thao.png`.

## 3. Khai báo

Thêm một dòng vào `COMPANIONS` trong [shared/companion.ts](../shared/companion.ts):

```ts
{ id: "thao", name: "Thảo" },
```

`id` phải trùng tên file. `name` là tên hiển thị, có dấu được. Đừng đổi `id` của nhân vật đã phát hành: ai đang chọn nhân vật đó sẽ mất lựa chọn.

## 4. Kiểm tra

```sh
npm test
npm run dev
```

Test báo lỗi nếu thiếu file, sai tỉ lệ, PNG không có kênh trong suốt, hoặc có file mà chưa khai báo. Test không biết hình có nằm đúng ô hay không, nên hãy xem bằng mắt: ở sảnh, mở hồ sơ, chọn nhân vật, lưu, rồi vào bàn.

## Hiệu ứng x2 / x3

Khi stack đạt gấp 2 hoặc 3 lần **tổng** buy-in (tính cả rebuy), nhân vật có nền vàng và nhãn `x2` / `x3`. Mức này chỉ đổi khi ván có kết quả, không đổi lúc đang cược. Nhân vật mới tự có hiệu ứng.

Hiện Tuấn, Long, Anh 7, Anh 10 và Thầy Ba có hình riêng cho x2 / x3. Nhân vật chưa có thì lúc chờ dùng tạm ô `win` của chính mình, các trạng thái khác giữ nguyên hình.

Để thêm hình riêng, chỉ cần thêm file, không sửa code:

- `src/assets/companions/<id>-x2.png`
- `src/assets/companions/<id>-x3.png`

Cùng khuôn 6 ô như trên. Có file riêng thì cả 6 trạng thái lấy từ file đó. Nếu chỉ có `-x2`, mức x3 cũng dùng nó.

Chỗ chỉnh: mốc x2 / x3 ở `companionBoost` trong [shared/companion.ts](../shared/companion.ts), màu và hình nền ở `.companion-boost` trong [src/index.css](../src/index.css).

## Thử x2 / x3 ở local

Mở 3 tab, mỗi tab đăng nhập một tên khác nhau và chọn nhân vật. Cả 3 buy-in bằng nhau rồi cùng all-in: nếu một người thắng trọn pot, người đó lên x3. Với 2 người thì lên x2.

Chủ bàn sửa stack không dùng để thử được: số chip cộng thêm cũng được tính là buy-in.
