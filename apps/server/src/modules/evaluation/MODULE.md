# evaluation

## Trách nhiệm
So kết quả review với các MR đã gán nhãn (golden set) và biến thành chỉ số so sánh được giữa các lần đổi prompt, rubric, model.

## API
- `load(only?)` → `GoldenDataset`: nạp và kiểm các case; nhãn hỏng thì ném `invalid_input`.
- `materialize(case, dir)` → `GitSource`: dựng repo git của case (SHA tất định), hoặc trả toạ độ nếu case là MR thật.
- `evaluate({ dataset, attempts, meta })` → `EvaluationReport`: chấm từng lần chạy và gộp chỉ số.
- `compare(report, baseline)`, `incompleteReasons(report)`, `toBaseline(report)`, `parseBaseline(raw)`, `render(report, comparison?)`.

## Sự kiện
Không phát, không nhận.

## Dữ liệu
Không có bảng. Chỉ đọc thư mục case được truyền vào (`goldenDir`).

## Port
Không cần port. `app/evaluation` chạy workflow review rồi đưa kết quả vào `evaluate`.

## Quyết định
- So khớp tất định, không dùng LLM chấm LLM: đúng file, và hoặc khớp từ khoá trong lời giải thích, hoặc trùng rule ở sát dòng.
- Mỗi finding chỉ tính cho một nhãn, để góp ý chung chung không ăn điểm nhiều lỗi.
- Câu hỏi không tính là tìm ra lỗi, vì nó không trừ điểm; được đếm riêng (`asked`).
- Precision là chặn dưới: vấn đề chưa gán nhãn bị tính là sai cho tới khi có người xem và gán nhãn.
- Precision chỉ tính finding của AI; phân tích tĩnh là tất định và có test riêng.
- Nhãn hoặc case đổi thì `digest` đổi và baseline cũ không còn so được.
