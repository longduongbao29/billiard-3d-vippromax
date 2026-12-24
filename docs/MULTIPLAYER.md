# Đấu 2 máy (không cần Internet, không cần tài khoản)

| Cách nối | PC - PC | Điện thoại - PC | Điện thoại - Điện thoại |
|---|---|---|---|
| Wi-Fi nội bộ | có | có | có |
| Bluetooth | không | không | có |

## Chơi
1. Hai máy vào cùng một Wi-Fi. Không có Wi-Fi thì bật điểm phát sóng trên một máy, máy kia nối vào.
2. Máy thứ nhất: **Đấu 2 máy → Tạo phòng**. Máy thứ hai: **Tìm phòng**, chọn phòng vừa hiện.
3. Chủ phòng đồng ý, chọn luật (8 bi, 9 bi, 3 băng) và ai đánh trước, rồi bấm bắt đầu.

Không thấy phòng: bấm **Nhập IP** và gõ địa chỉ đang hiện trên máy chủ phòng. Lần đầu tạo phòng trên Windows, tường lửa có thể hỏi: chọn cho phép ở mạng riêng.
Một số Wi-Fi quán cà phê, khách sạn chặn các máy nhìn thấy nhau; khi đó dùng điểm phát sóng.

## Bluetooth (2 điện thoại Android)
- Máy tạo phòng hiện hộp thoại xin cho máy khác nhìn thấy trong 5 phút: chọn Cho phép. Máy kia sẽ thấy **tên Bluetooth của điện thoại**, không phải tên người chơi.
- Android 12 trở lên hỏi quyền "Thiết bị ở gần". Android 11 trở xuống hỏi quyền Vị trí, và phải bật Vị trí thì mới tìm được máy chưa ghép đôi.
- Lần đầu nối, cả hai máy hỏi ghép đôi: bấm Đồng ý trên cả hai.

## Đã kiểm tra gì
- PC - PC: chơi thật bằng hai cửa sổ trên cùng một máy.
- Android, phần Wi-Fi (`PeerLinkPlugin.java`): chạy lớp thật trên JVM (phần Android được giả lập) nối với bản PC, cả hai chiều.
- Android, phần Bluetooth: mới biên dịch, **chưa chạy trên điện thoại thật**.

## Đồng bộ hai máy
- Hai máy tính đường bi bằng cùng những bước 0,01 giây, dù màn hình 60 hay 144 hình/giây, nên bi dừng ở đúng cùng một chỗ. Máy người
  đánh vẫn gửi kết quả cuối để máy kia đối chiếu.
- Hai máy đo độ trễ mỗi giây một lần. Máy xem bắt đầu động tác gậy trễ bao nhiêu thì bỏ qua bấy nhiêu, nên hai gậy chạm bi gần như cùng lúc.
- Android giữ Wi-Fi ở chế độ trễ thấp trong lúc nối (`WifiLock`). **Phần này chưa đo trên điện thoại thật.**
- Đã đo bằng hai cửa sổ trên một PC (60 và 30 hình/giây, 11 cú): bi lệch 0; gậy chạm bi lệch nhau tối đa 19 ms, và 11 ms khi giả lập
  mạng trễ 60 ms mỗi chiều.
- Cả hai máy cần bản 2.5 (sút tê có từ bản này). Nối với bản cũ vẫn chơi được nhưng đường bi lúc lăn có thể khác nhau.
