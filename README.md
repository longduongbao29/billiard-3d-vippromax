<div align="center">
<img src="assets/icons/app-256.png" width="120" alt="">

# Billiard 3D VipProMax

**Game bi-a 3D cho anh em nghiện bi-a mà không phải lúc nào cũng đi chơi được.**<br>
Miễn phí 100% · Mã nguồn mở · Chơi offline · Đấu nhau qua Wi-Fi hoặc Bluetooth

### [⬇️ Tải cho Windows, Android, iPhone](https://github.com/longduongbao29/billiard-3d-vippromax/releases/latest)

Thấy hay thì cho xin 1 ⭐ nhé!

<img src="docs/img/menu.jpg" width="720" alt="Màn hình chính">

<img src="docs/img/jump.jpg" width="175" alt="Sút tê"> <img src="docs/img/kick.jpg" width="175" alt="À băng"> <img src="docs/img/nine.jpg" width="175" alt="9 bi"> <img src="docs/img/hand.jpg" width="175" alt="Che lỗ">
</div>

## Có gì trong game

- **8 bi, 9 bi, 3 băng, bi-a bài, bàn tự do.** Đánh với máy, hai người chung một máy, hoặc hai máy.
- **Đủ bài:** áp phê, trô, cu lê, à băng, sút tê (đánh bi bay qua bi khác).
- **Giải trí:** thổi gió, phá bi, lấy tay che lỗ, nam châm…
- **Học viện:** từ thế đứng, cầm cơ đến đi bi nâng cao, có con mèo chỉ từng bước.
- Đổi gậy, bộ bi, bàn; tự chỉnh góc nhìn, phím tắt.
- Không quảng cáo, không tài khoản, không bán gì.

## Cài đặt

Tải ở [trang Releases](https://github.com/longduongbao29/billiard-3d-vippromax/releases/latest).

| Máy | Cách cài |
|---|---|
| **Windows** | Giải nén file `.zip`, mở `Billiard3D-VipProMax.exe`. Nếu Windows hỏi: *More info → Run anyway* (app chưa mua chữ ký số). |
| **Android** | Mở file `.apk`, cho phép cài từ nguồn này. |
| **iPhone / iPad** (iOS 16.4 trở lên) | File `.ipa` chưa có chữ ký của Apple nên không bấm là cài được: dùng [Sideloadly](https://sideloadly.io) hoặc [AltStore](https://altstore.io) trên máy tính với Apple ID miễn phí của bạn. Với Apple ID miễn phí, 7 ngày phải ký lại một lần. |

### Tự cập nhật

Sau bản 2.9.3, khi có mạng app tự hỏi GitHub xem có bản mới không (không gửi gì về bạn). Windows tải ngầm rồi tự cài khi bạn đóng app; Android tải ngầm rồi hỏi bạn trước khi cài; iPhone chỉ báo và mở trang tải. Tắt ở **Cài đặt → Cập nhật**.

## Đấu với bạn bè

1. Hai máy vào chung một Wi-Fi, hoặc một máy bật điểm phát sóng cho máy kia nối vào. Không cần internet.
2. Vào **Đấu 2 máy**, một người bấm **Tạo phòng**.
3. Người kia bấm **Tìm phòng**, thấy tên thì bấm **Vào**. Không thấy thì chọn **Nhập IP** và gõ địa chỉ đang hiện trên máy tạo phòng.

Wi-Fi chơi được giữa Windows, Android và iPhone. Bluetooth chỉ dùng giữa hai điện thoại Android.

## Tự build

Cần Node.js 22 trở lên.

```bash
npm install
npm start              # chạy trên máy tính
npm test               # chạy bộ kiểm thử
npm run package        # bản Windows, ra thư mục dist/
npm run android:apk    # bản Android, cần Android SDK và JDK 17
npm run ios:sync       # chuẩn bị project iPhone, rồi mở ios/App bằng Xcode
```

Bản iPhone được build tự động trên GitHub Actions (`.github/workflows/ios.yml`). Tài liệu kỹ thuật nằm trong `docs/`.

## Giấy phép

Mã nguồn: [MIT](LICENSE), cứ lấy về dùng, sửa, chia sẻ. Ảnh và âm thanh của tác giả khác giữ giấy phép riêng, xem [CREDITS.md](CREDITS.md).
