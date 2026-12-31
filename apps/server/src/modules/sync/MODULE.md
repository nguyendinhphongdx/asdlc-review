# sync

## Trách nhiệm
Đồng bộ dữ liệu giữa nhiều máy của một người qua một repo git riêng tư: đẩy, lấy, trộn ba bên, khôi phục, và chỉ định một máy được tự review/merge.

## API
`status`, `connect`, `disconnect`, `push`, `pull`, `merge(choices)`, `restore(id)`, `discard`, `backups`, `restoreBackup(name)`, `claimRunner`, `isRunner`, `autoSync`, `setAutoSync({ autoSync, pushEveryMin })`, `exportFile`, `importFile`, `diffVersion(id)`, `exportVersion(id, password)`.

## Sự kiện
Không phát, không nhận (app/ gọi `autoSync` theo nhịp).

## Dữ liệu
Không có bảng riêng; trạng thái, gốc chung và bản sao lưu nằm ở `<dataDir>/sync/`. Đọc/ghi bảng của module khác **chỉ theo mô tả `SyncTableSpec` mà module chủ khai báo** (`modules/<tên>/sync.ts`), đây là ngoại lệ duy nhất của quy tắc sở hữu dữ liệu.

## Port
`password`, `auth(url)`, `busy()`, `applied()` (xem ports.ts).

## Quyết định
- Không đồng bộ `Secret`, hàng đợi, nhật ký webhook, cache thiết kế.
- So ba bên với bản đồng bộ gần nhất nên không cần cột thời điểm sửa hay đánh dấu xoá.
- Chu kỳ tự đẩy (`pushEveryMin`, mặc định 10 phút) là cài đặt riêng từng máy, lưu ở `state.json`. Review mới cũng chờ đủ chu kỳ; không có thay đổi thì không tạo bản nào.
- Dữ liệu luôn nén và mã hoá AES-256-GCM trước khi rời máy; repo công khai bị từ chối.
