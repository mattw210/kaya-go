# Hướng dẫn cài Kaya Go lên iPhone (100% Offline)

Vì Apple chỉ cho phép biên dịch file `.ipa` (`arm64`) bằng Xcode trên macOS (không thể biên dịch trực tiếp trên Windows), dự án đã chuẩn bị sẵn **2 cách chuẩn chỉnh** để bạn cài **Kaya Go** lên iPhone cực nhanh:

---

## Cách 1: Build file `.ipa` chính gốc bằng GitHub Actions (Miễn phí) rồi Sideload

Thư mục này đã có sẵn toàn bộ mã nguồn SwiftUI + `WKWebView` iOS (`ios/`) kèm kịch bản tự động build `.ipa` trên máy Mac miễn phí của GitHub (`.github/workflows/build-ios-ipa.yml`).

1. Tạo 1 repository mới trên GitHub (chế độ **Private** hay **Public** đều được, miễn phí).
2. Upload/Push toàn bộ thư mục `co-vay` lên repository đó (đảm bảo giữ nguyên thư mục `.github/workflows/build-ios-ipa.yml`).
3. Trên trang GitHub repo, vào tab **Actions** → chọn **Build iOS KayaGo IPA** → bấm **Run workflow** (hoặc chờ tự chạy sau khi push, mất khoảng 2 phút).
4. Sau khi dấu tích xanh hiện lên, kéo xuống mục **Artifacts** và tải về **`KayaGo-iOS-IPA`** → giải nén để lấy file **`KayaGo.ipa`**.
5. Cài **`KayaGo.ipa`** lên iPhone bằng công cụ sideload bạn đang dùng:
   - **Sideloadly** (trên Windows): cắm cáp iPhone → kéo thả `KayaGo.ipa` vào → nhập Apple ID → bấm **Start**.
   - **AltStore / SideStore**: chuyển `KayaGo.ipa` vào iPhone → mở bằng AltStore/SideStore để cài.
   - **TrollStore** (nếu máy hỗ trợ): cài trực tiếp, không bao giờ hết hạn.
6. Vào **Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị** → Tin cậy chứng chỉ Apple ID của bạn → Mở **Kaya Go** chơi **100% offline**!

> *(Nếu bạn có máy Mac cài sẵn Xcode + Homebrew, chỉ cần mở Terminal trong thư mục `ios/`, chạy `brew install xcodegen && xcodegen generate`, rồi mở `KayaGo.xcodeproj` bấm Run thẳng vào iPhone.)*

---

## Cách 2: Cài dạng App Toàn Màn Hình (PWA) — Không bao giờ hết hạn 7 ngày!

Nếu bạn ngại phải gia hạn chứng chỉ mỗi 7 ngày như khi sideload bằng Apple ID miễn phí:

1. Push thư mục `co-vay` lên 1 GitHub repo **Public** → vào **Settings → Pages** → bật **GitHub Pages** (Branch `main`, folder `/ (root)`).
2. Mở đường link GitHub Pages đó **đúng 1 lần duy nhất** bằng **Safari** trên iPhone.
3. Bấm nút **Chia sẻ (Share)** ở dưới cùng → chọn **Thêm vào Màn hình chính (Add to Home Screen)** → bấm **Thêm**.
4. **Xong!** Service Worker (`sw.js`) đã lưu toàn bộ game vào bộ nhớ iPhone. Từ lúc này bạn có thể **tắt Wi-Fi / bật Chế độ máy bay**, mở icon **Kaya Go** ngoài màn hình chính là chơi toàn màn hình mượt mà như app native, **vĩnh viễn không hết hạn**.

---

## Cách 3: File `KayaGo-iPhone-Offline.html` độc lập

File **`KayaGo-iPhone-Offline.html`** (~150 KB) đã gộp toàn bộ code, giao diện, AI và âm thanh vào duy nhất 1 file HTML — bạn có thể copy trực tiếp vào ứng dụng **Tệp (Files)** trên iPhone để mở bất cứ lúc nào.
