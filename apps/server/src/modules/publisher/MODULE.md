# publisher

## Trách nhiệm
Dựng nội dung (Markdown) của comment tổng hợp, comment inline và câu trả lời chat từ kết quả review; không gửi đi đâu.

## API
- `renderSummary(report)`, `renderInline(report, { minSeverity, max })`, `renderStatus`, `renderLeaderboard`.
- `summaryMarker`, `inlineMarker` để nền tảng tìm lại comment cũ khi cập nhật.

## Sự kiện
Không phát, không nhận.

## Dữ liệu
Không có.

## Port
Không cần port.

## Quyết định
- Tách "dựng nội dung" khỏi "gửi": việc gửi là của `scm`, ghép hai bên là của `app/workflows`.
- Hỗ trợ `vi` và `en`.
- Comment tổng hợp gọn: phần hiện ngay chỉ có điểm, tóm tắt ≤ 2 câu và tối đa 5 việc cần sửa trước (kèm một dòng gợi ý); điểm theo hạng mục, chi tiết từng vấn đề, góp ý nhỏ, câu hỏi, điểm tốt nằm trong `<details>`. Giao diện soạn comment (`features/reviews/details-md.ts`) chuyển `<details>` qua lại để không làm hỏng khi sửa bản nháp.

## Văn phong comment
Comment đăng lên MR viết như người review: không tiêu đề máy, bảng điểm, emoji hay mã rule; điểm và thống kê chỉ hiện trong app. Giữ một dòng "AI reviewer" để người đọc không nhầm là người viết.
