# sync

## Trách nhiệm
Đồng bộ dữ liệu giữa nhiều máy của một người qua một repo git riêng tư: đẩy, lấy, trộn ba bên, khôi phục, và chỉ định một máy được tự review/merge.

## API
`status`, `connect`, `disconnect`, `push`, `pull`, `merge(choices)`, `restore(id)`, `discard`, `backups`, `restoreBackup(name)`, `claimRunner`, `isRunner`, `autoSync`, `exportFile`, `importFile`.

## Sự kiện
Không phát, không nhận (app/ nghe sự kiện review để gọi `autoSync`).

## Dữ liệu
Không có bảng riêng; trạng thái, gốc chung và bản sao lưu nằm ở `<dataDir>/sync/`. Đọc/ghi bảng của module khác **chỉ theo mô tả `SyncTableSpec` mà module chủ khai báo** (`modules/<tên>/sync.ts`), đây là ngoại lệ duy nhất của quy tắc sở hữu dữ liệu.

## Port
`password`, `auth(url)`, `busy()`, `applied()` (xem ports.ts).

## Quyết định
- Không đồng bộ `Secret`, hàng đợi, nhật ký webhook, cache thiết kế.
- So ba bên với bản đồng bộ gần nhất nên không cần cột thời điểm sửa hay đánh dấu xoá.
- Dữ liệu luôn nén và mã hoá AES-256-GCM trước khi rời máy; repo công khai bị từ chối.
