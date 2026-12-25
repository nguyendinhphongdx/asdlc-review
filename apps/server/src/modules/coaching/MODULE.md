# coaching

## Trách nhiệm
Hồ sơ phát triển từng thành viên từ lịch sử review: MR đã làm, vấn đề lặp lại và xu hướng; AI lập kế hoạch cải thiện; theo dõi kế hoạch cũ trên các MR sau đó.

## API
- `profile(memberId)`, `summaries()`, `createPlan(memberId)`, `removePlan(planId)`.

## Sự kiện
Không phát, không nhận.

## Dữ liệu
`MemberPlan` (prisma/schema/coaching.prisma). Hồ sơ không lưu: tính lại mỗi lần đọc (180 ngày).

## Port
- `MemberSource.get(id)`, `HistorySource.history(since)`, `PlanWriter.write(system, user)` (adapter ở `app/adapters/coaching.ts`).

## Quyết định
- Số liệu, xu hướng và theo dõi kế hoạch do code tính; AI chỉ viết nội dung kế hoạch. Finding bị đánh dấu không đồng ý không tính.
- Không gửi tên hay tài khoản thành viên cho AI. Tiêu đề MR/finding là dữ liệu không tin cậy.
- Dùng để hỗ trợ phát triển, không xếp hạng; không đăng lên MR hay đâu khác.
