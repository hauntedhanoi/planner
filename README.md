# Planner

Web app cá nhân để quản lý deadline, hồ sơ du học và giờ học. App nối với Google Calendar, và có thể thêm vào màn hình iPhone để dùng như một app.

- **Hôm nay:** việc nên làm trước, lịch hôm nay và các việc tiếp theo.
- **Deadline:** việc được chia nhóm Trễ hạn / Trong 3 ngày / Trong 2 tuần / Sau đó. Bài trên Google Classroom chưa có trong danh sách sẽ được hiện riêng.
- **Hồ sơ:** mỗi trường có hạn nộp, trạng thái và checklist các mục còn thiếu.
- **Tuần:** số giờ mỗi calendar trong tuần này so với tuần trước, và lịch làm việc đề xuất.

Màu nền phía sau là số giờ thật trong tuần của từng calendar.

## Cách hoạt động

| Phần | Nằm ở đâu |
|---|---|
| Giao diện | Repo này, chạy trên GitHub Pages |
| Dữ liệu (việc, trường, cài đặt) | Google Sheet của bạn |
| Phần xử lý (đọc lịch, xếp lịch, ghi lên Calendar) | Apps Script nằm trong Google Sheet đó |

Repo này **không chứa dữ liệu cá nhân**. Link Web App và mã truy cập chỉ lưu trong trình duyệt trên máy bạn.

**Nguyên tắc xếp lịch:**
- Lịch cố định (trường, lớp học, tennis…) không bao giờ bị dời.
- Việc được xếp vào giờ trống, việc có hạn sớm nhất được xếp trước, việc quan trọng hơn thắng khi hạn gần bằng nhau.
- Một khung làm việc dài tối đa 90 phút, có 15 phút nghỉ, mỗi ngày tối đa 5 giờ tự học. Đổi được trong Cài đặt.
- Deadline còn xa chỉ được xếp phần chia đều cho tuần này.
- Việc nào không đủ giờ trước hạn sẽ được báo rõ thiếu bao nhiêu.
- App **chỉ ghi lên Calendar khi bạn bấm "Đưa lên Calendar"**, hoặc khi bạn bật "Tự xếp lại". Mỗi khung app tạo đều được gắn nhãn riêng, nên khi xếp lại, app chỉ dời hoặc xoá khung của chính nó.

## Cài đặt lần đầu (khoảng 10 phút)

1. Tạo một Google Sheet mới, đặt tên `Planner`.
2. Trong Sheet: **Extensions → Apps Script**.
3. Xoá code mẫu, rồi tạo 2 file và dán nội dung từ thư mục [`apps-script/`](apps-script/):
   - `Code.gs`
   - `Scheduler.gs`
4. Bấm biểu tượng bánh răng **Project Settings**, tick **Show "appsscript.json" manifest file in editor**. Mở `appsscript.json` và dán nội dung file cùng tên trong repo.
5. Chọn hàm `setup` rồi bấm **Run**. Google sẽ hỏi quyền truy cập Sheet và Calendar:
   - Bấm **Advanced**, rồi **Go to Planner (unsafe)**. Cảnh báo này xuất hiện vì đây là script do chính bạn viết, chưa qua Google duyệt.
   - Bấm **Allow**.
6. Trong Sheet giờ có tab **Settings**. Copy giá trị ở dòng `token`, đây là mã truy cập.
7. Trong Apps Script, bấm **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Bấm **Deploy** rồi copy link **Web app URL** (đuôi `/exec`).
8. Mở app, bấm nút bánh răng rồi dán link Web App và mã truy cập. Bấm **Lưu cài đặt**.

### Thêm vào màn hình iPhone

Mở link app bằng Safari, bấm **Share → Add to Home Screen**, giữ bật **Open as Web App**, rồi bấm **Add**.

### Khi cập nhật code

Sau khi `Code.gs` hoặc `Scheduler.gs` đổi: **Deploy → Manage deployments → Edit (bút chì) → Version: New version → Deploy**. Link Web App giữ nguyên.

## Phát triển

```bash
TZ=Asia/Ho_Chi_Minh node tests/scheduler.test.js
TZ=Asia/Ho_Chi_Minh node tests/appsscript.mock.test.js
python3 -m http.server 8000   # rồi mở http://localhost:8000
```

`apps-script/Scheduler.gs` là bản sao của `scheduler.js`. Sửa `scheduler.js` xong thì chạy `cp scheduler.js apps-script/Scheduler.gs`.
