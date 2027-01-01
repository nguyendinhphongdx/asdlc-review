# routing

## Trách nhiệm
Quyết định một MR đã review thuộc luồng thường quy (không cần người) hay cần người, kèm mọi lý do.

## API
- `decide(facts, policy, framework)` → `RoutingDto` (hàm thuần, đồng bộ).

## Sự kiện
Không phát, không nhận.

## Dữ liệu
Không có bảng. `app/` lưu `RoutingDto` cùng lượt review (module `reviews`).

## Port
Không cần port: workflow đưa đủ dữ kiện vào.

## Quyết định
- Mặc định là cần người. File không nhận ra, diff không đọc được đều là cần người.
- Luật tất định mở cổng; AI (`behavior`, finding) chỉ thêm được lý do cần người, vì diff là dữ liệu không tin cậy.
- Không dùng tiêu đề, mô tả MR hay điểm số.
- Vùng nhạy cảm có sẵn không tắt được; framework và `.asdlc.yml` chỉ thêm.
- Không dùng chung với `reviewer.classify`: hàm đó chọn sơ đồ để vẽ, nhận nhầm thì vô hại.
- `eligible` tách khỏi `lane` để quan sát được loại thay đổi mà framework chưa bật.
