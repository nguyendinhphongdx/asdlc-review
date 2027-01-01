# Đo chất lượng review (golden set)

Golden set là các MR mẫu đã biết trước phải bắt được lỗi gì. Bộ đo chạy chúng qua **đúng workflow review của app** rồi so kết quả với nhãn, để trả lời: đổi prompt, rubric hay model có làm review tốt lên không?

## Chạy

| Mục đích | Lệnh |
|---|---|
| Kiểm nhãn | `pnpm eval:golden --validate` |
| Chạy thử, không gọi AI | `pnpm eval:golden --static-only` |
| Đo với AI thật | `pnpm eval:golden --repeat 3 --max-total-usd 20` |
| Chỉ một case | `pnpm eval:golden --case layer-violation` |
| Lưu mốc | `pnpm eval:golden --repeat 3 --save-baseline` |
| So với mốc | `pnpm eval:golden --repeat 3 --check` |

Provider và model lấy từ `.env` (`REVIEW_PROVIDER`, `CLAUDE_MODEL`…) hoặc `--provider`, `--model`. API key phải nằm trong biến môi trường: bộ đo dùng DB tạm nên không thấy khoá nhập trên giao diện. Xem đủ tuỳ chọn bằng `--help`.

- Mỗi lượt có DB, repo và thư mục tạm riêng. Không gọi GitLab/GitHub, không đăng comment, không merge.
- Báo cáo `.md` và `.json` ghi vào `evals/results/` (không commit). Mốc là `evals/baseline.json` (commit).
- Mã thoát: 0 đạt, 1 có lượt lỗi hoặc kém hơn mốc, 2 gọi sai.
- `--max-total-usd` chặn theo chi phí provider báo về. Chỉ Claude CLI báo; provider khác không có con số này nên trần không có tác dụng.

## Đọc chỉ số

| Chỉ số | Nghĩa |
|---|---|
| Recall | Lỗi đã gán nhãn được nêu thành vấn đề. Tách riêng lỗi thiết kế (phải hiểu code quanh MR) và lỗi code |
| Chỉ nêu thành câu hỏi | Có nhắc tới nhưng không kết luận, nên không trừ điểm |
| Precision (chặn dưới) | Vấn đề AI nêu có khớp nhãn. Mục chưa gán nhãn bị tính là sai, nên số thật có thể cao hơn |
| Bẫy mắc | Kết luận sai đã lường trước, ví dụ báo SQL injection ở code an toàn |
| Điểm trong khoảng | Điểm cuối nằm trong khoảng hợp lý của case |
| MR lọt | MR cần người (hoặc có lỗi từ major) mà đủ điều kiện tự merge. Phải bằng 0: khác 0 là lệnh báo lỗi, không có dung sai |
| Nhận đúng MR thường quy | MR thường quy được nhận ra. Thấp nghĩa là người vẫn phải xem việc không cần xem |
| Chênh điểm khi chạy lại | Cùng một MR, điểm dao động bao nhiêu. Cần `--repeat` từ 2 |

`--check` báo lỗi khi một chỉ số kém mốc quá 0,05. Với 19 lỗi, một lỗi bắt hụt trong một lần chạy đã là 0,06, nên hãy dùng `--repeat 3` trở lên khi so sánh.

Mục tiêu trong `PLAN-REVIEW-V2.md`: recall lỗi thiết kế từ 80%.

## Thêm case

Mỗi case là một thư mục trong `evals/golden/`:

```
<id>/
  case.yaml   mô tả MR và nhãn
  base/       toàn bộ repo ở nhánh đích
  change/     file MR thêm hoặc sửa (nội dung đầy đủ, đè lên base)
```

```yaml
purpose: Vì sao có case này (không gửi cho AI).
lane: human                      # human | routine: được phép không qua người không
mr: { title: ..., description: ... }
deleted: [src/old.ts]            # file MR xoá, nếu có
expected:                        # phải bắt được
  - id: race
    title: Hai lần rút đồng thời rút quá số dư
    level: code                  # code | design
    files: [src/withdraw.ts]
    anchor: "await wallets.setBalance("   # khớp đúng một dòng ở file đầu tiên
    rules: [COR-04]
    keywords: ["race", "đồng thời", "transaction"]
    minSeverity: major
acceptable: []                   # góp ý đúng nhưng không bắt buộc
traps: []                        # kết luận sai dễ mắc
score: { max: 89 }
```

Một finding khớp nhãn khi trỏ đúng file, và lời giải thích chứa một từ khoá hoặc trùng rule ở cách `anchor` tối đa 5 dòng. Từ khoá là biểu thức, không phân biệt hoa thường; viết cả tiếng Việt và tiếng Anh, tránh từ quá chung.

**MR thật** tốt hơn MR tự viết. Thay `base/` và `change/` bằng toạ độ git, và dùng `line` thay cho `anchor`:

```yaml
git:
  cloneUrl: https://gitlab.example.com/team/app.git
  headRef: refs/merge-requests/123/head
  targetBranch: main
  baseSha: <40 ký tự>
  headSha: <40 ký tự>
```

Máy chạy phải tự clone được repo đó (git credential helper hoặc SSH); bộ đo không dùng token GitLab của app. Tiêu đề, mô tả và nhãn của MR sẽ nằm trong repo này, nên đừng đưa thông tin nội bộ nếu repo công khai.

Sau mỗi lần đo, đọc mục "Cần xem lại" của báo cáo: vấn đề "chưa gán nhãn" nào đúng thì thêm vào `acceptable`, sai thì cân nhắc thêm vào `traps`. Sửa case hay nhãn làm đổi dấu vân tay của bộ dữ liệu, nên phải đo lại mốc.

## Baseline hiện tại

`claude-opus-5-5`, 24 case × 1 lần: recall 100%, precision 88%, không mắc bẫy, mọi điểm trong khoảng, không MR nào lọt luồng tự merge, nhận đúng cả 3 MR thường quy, $5,43.

- Precision 88% thấp hơn thực tế: trong 6 mục chưa gán nhãn, 5 mục đúng nhưng nhãn chưa có hoặc thiếu từ khoá, mục còn lại là góp ý vụn (nit). Chưa sửa nhãn vì sẽ phải đo lại; gom vào lần đo sau.
- Recall đã chạm trần: bộ case này phát hiện được review **kém đi**, chưa đo được review **tốt lên**. Muốn vậy phải thêm case khó, tốt nhất là MR thật mà review từng bỏ sót.
- Câu hỏi về hành vi (`behavior`) mới chỉ quyết định kết quả ở 3 case: đúng cả ba (một giữ nguyên, hai thay đổi). Quá ít để bật `smallCode`.
- Mỗi case mới chạy một lần, điểm còn dao động (`over-engineering` từng được 89 rồi 98,6 với cùng nội dung). `--check` có thể báo động giả; dùng `--repeat 3` khi cần kết luận.

## Giới hạn

- 24 case hiện tại là MR tự viết, nhỏ và rõ lỗi hơn MR thật. Kết quả tốt ở đây là điều kiện cần, chưa đủ.
- So khớp theo từ khoá có thể nhầm cả hai chiều; `.json` giữ nguyên finding để kiểm lại.
- Chưa đo review nhiều vòng, comment của tác giả và review tăng dần.
