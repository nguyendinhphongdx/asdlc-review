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
- Comment tổng hợp đầy đủ: mọi vấn đề đều hiện với vị trí, lý do và đề xuất; vấn đề từ `major` kèm code dẫn chứng ngay tại chỗ, code của góp ý nhỏ nằm trong `<details>`. Cuối comment mời tác giả phản biện. Quá 60.000 ký tự thì góp ý nhỏ rút còn một dòng. Giao diện soạn comment (`features/reviews/details-md.ts`) chuyển `<details>` qua lại để không làm hỏng khi sửa bản nháp.

## Văn phong comment
Comment đăng lên MR viết như người review: không tiêu đề máy, bảng điểm, emoji hay mã rule; lỗi từ `major` trở lên ghi mức độ trước tiêu đề (`[Blocker]`, `[Critical]`, `[Major]`) và câu mở đầu đếm theo mức; điểm và thống kê chỉ hiện trong app. Giữ một dòng "AI reviewer" để người đọc không nhầm là người viết.
