# Billiard 3D VipProMax trên Android (APK)

App web được đóng gói bằng Capacitor 6 (landscape, toàn màn hình, giữ màn hình sáng).

## Build lại APK
```
npm run android:apk
```
Kết quả: `dist/Billiard3D-VipProMax.apk`. Lệnh này tự chạy: `build:www` (tạo thư mục `www/` từ `index.html`, `src/`, `assets/`, three.js) -> `cap sync android` -> `gradlew assembleDebug` (dùng JDK 17 tại `D:\env\jdk17`) -> copy APK ra `dist/`.
Chỉ đồng bộ web mà không build: `npm run android:sync`.

Yêu cầu: JDK 17 (`JAVA_HOME`), Android SDK (`ANDROID_HOME`, platform android-34 + build-tools). Lần đầu Gradle cần Internet để tải thư viện.

## Cài lên điện thoại
- Cách 1: copy `Billiard3D-VipProMax.apk` vào điện thoại (cáp USB, Zalo, Drive...), mở file, bật "Cài ứng dụng không rõ nguồn gốc" cho ứng dụng đang mở file khi được hỏi, rồi bấm Cài đặt.
- Cách 2: bật Gỡ lỗi USB rồi chạy `adb install -r dist\Billiard3D-VipProMax.apk`.

## Lưu ý
- Đây là APK **debug-signed** (khóa debug của Android), chỉ để dùng cá nhân/thử nghiệm, không đưa lên Google Play. Muốn phát hành cần tạo keystore và build `assembleRelease`.
- Nút Back của Android: đóng hộp thoại/menu đang mở, nếu không thì rời bài đang học về Học viện, nếu không nữa thì thu nhỏ app (`src/mobile.js`).
- Icon được vẽ bằng `node scripts/make-icons.mjs` (bi số 8).
- Quyền: Internet (tải meme lần đầu), Wi-Fi và Bluetooth (đấu 2 máy, xem `docs/MULTIPLAYER.md`). App chỉ hỏi quyền Bluetooth khi bạn chọn đấu qua Bluetooth.
- `www/` và `android/app/build` là sản phẩm build, đã nằm trong `.gitignore`.
