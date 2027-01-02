# Thiết kế: phân luồng MR (MR nào không cần người)

Trạng thái: **đã duyệt**, bước 0, 1, 2 đã làm (xem [Tiến độ](#tiến-độ)). Luồng quyết định việc tự comment; tự merge vẫn chạy theo luật cũ đã siết.

## 1. Mục tiêu

- MR nhỏ, đơn giản: AI review, tự comment, đạt thì tự merge, có nhật ký. Không cần người.
- MR đụng schema, logic, thiết kế, phân quyền, tiền, CI…: người review như hiện nay, AI chỉ hỗ trợ.
- Người dùng luôn trả lời được: vì sao MR này tự merge, vì sao MR kia đợi tôi?

Ngoài phạm vi: tự sửa code, thay cho phê duyệt bắt buộc của GitLab/GitHub, gom lại toàn bộ cấu hình (chỉ gom phần liên quan, xem mục 6).

## 2. Hiện trạng, đo trên golden set

Áp luật tự merge hiện tại (điểm ≥ 70, không có lỗi blocker/critical) lên hai lần đo baseline, 14 MR có lỗi và 2 MR sạch:

| | Luật hiện tại | Luật đề xuất |
|---|---|---|
| MR có lỗi vẫn được merge | **4/14**, cả hai lần đo | 0/14 |
| MR sạch được merge | 2/2 | 1/2 |

Bốn MR lọt: `duplicate-helper`, `layer-violation`, `n-plus-one`, `over-engineering`. AI đều bắt được lỗi, nhưng lỗi ở mức major thì luật hiện tại không chặn. MR sạch bị giữ lại là `clean-rename`, vì sửa `session.ts` (vùng xác thực).

Mô phỏng chưa gồm cổng "AI xác nhận hành vi" (mục 4), và luật được chỉnh trên chính 16 MR này, nên 0/14 chưa phải con số cho MR thật.

Các vấn đề khác tìm thấy khi đọc code:

1. **Điểm không dùng làm cổng được.** Cùng nội dung, `over-engineering` được 89 rồi 98,6 điểm.
2. **Loại MR nhận sai file.** `classifyMr` coi `requirements.txt`, `CMakeLists.txt`, `prompts/*.txt`, `docs/build.js` là tài liệu, và `src/spec/engine.ts` là test. Hiện chỉ ảnh hưởng sơ đồ; dùng để quyết định merge thì là lỗ hổng.
3. **`AGENTS.md`, `CLAUDE.md`, skill cũng bị coi là tài liệu**, trong khi chúng điều khiển AI review các MR sau.
4. **Tiêu đề MR quyết định loại** (`refactor`, `fix`). Tác giả viết tiêu đề nên không được dùng nó để nới.
5. **MR không có pipeline vẫn merge được**: `gitlabBlocker` chỉ xét pipeline khi có.
6. Chưa phân biệt MR từ fork.

## 3. Mô hình

Hai câu hỏi tách rời, trả lời ở hai thời điểm:

- **Luồng** (từ diff, trước khi gọi AI): MR này có *được phép* không qua người không? → `routine` (thường quy) hoặc `human` (cần người).
- **Kết quả** (sau khi AI review): MR này có *đạt* không?

| | Đạt | Chưa đạt |
|---|---|---|
| **Thường quy** | Comment và merge | Comment, trả về tác giả. Push sửa thì review lại. Không làm phiền người review |
| **Cần người** | Vào hàng "Cần bạn", kèm lý do | Vào hàng "Cần bạn", kèm lỗi |

Nguyên tắc:

- **Mặc định là cần người.** Không nhận ra được thì là `human`.
- **Code mở cổng, AI chỉ được đóng cổng.** Diff là dữ liệu không tin cậy; một MR lừa được AI vẫn phải qua mọi cổng tất định.
- **Không dùng điểm** để quyết định merge. Chỉ dùng finding và tín hiệu.
- **Chỉ siết, không nới**: `.asdlc.yml` thêm được vùng nhạy cảm, không bỏ được.

## 4. Luật phân luồng

### Cổng 1: loại thay đổi (tất định)

| Loại | Điều kiện | Luồng |
|---|---|---|
| Tài liệu | Mọi file là `.md/.rst/.adoc`, hoặc ảnh trong `docs/`. Không gồm `.mdx`, `.svg` (chạy được code) và file harness | `routine` |
| Chỉ thêm test | Mọi file là test, không xoá dòng assertion, không thêm skip/only | `routine` |
| Code nhỏ | ≤ 50 dòng logic, ≤ 5 file, có test đổi kèm, không phải file mới ngoài test | `routine` **nếu** qua cổng 3 |
| Còn lại | | `human` |

### Cổng 2: vùng nhạy cảm (tất định, thắng mọi loại ở trên)

Chạm một file là `human`, kèm tên vùng để hiện cho người đọc:

| Vùng | Ví dụ |
|---|---|
| Dữ liệu | migration, `.sql`, `.prisma`, schema GraphQL/proto |
| Hợp đồng API | route, controller, openapi, `packages/contracts` |
| Bảo mật | auth, session, permission, secret, crypto |
| Tiền | payment, billing, wallet, price |
| CI và hạ tầng | workflow, Dockerfile, terraform, k8s |
| Phụ thuộc | manifest và lockfile, gồm `requirements*.txt` |
| Harness | `AGENTS.md`, `CLAUDE.md`, `.claude/**`, `.cursor/**`, `.asdlc.yml`, cấu hình lint/type |
| Tài liệu quy ước | kiến trúc, ADR, convention, và mọi tài liệu mà file harness dẫn tới |
| Kiến trúc | phải chia khu vực để review, hoặc có ≥ 2 khu vực phụ thuộc nhau |

Mọi vùng có sẵn đều **khoá**: framework và repo chỉ thêm, không tắt được. MR từ fork hoặc không rõ nguồn luôn là `human`. Vùng dữ liệu, API, bảo mật, tiền chỉ xét file code: tài liệu nói về thanh toán không bị tính.

### Cổng 3: AI xác nhận (chỉ áp cho "Code nhỏ")

AI trả thêm `behavior: unchanged | changed | unsure` cho cả MR. Chỉ `unchanged` mới giữ được `routine`. Đây là chỗ giữ đúng yêu cầu "đụng logic thì cần người": đổi tên, tách hàm thì đi tiếp; đổi điều kiện hay luồng chạy thì sang người.

### Cổng 4: kết quả

**Đạt** khi đủ tất cả:

- Review đúng commit mới nhất, không sót file.
- Không có finding loại vấn đề từ **major** trở lên; không có câu hỏi từ major trở lên.
- Lượt review không bị cắt ngữ cảnh và `.asdlc.yml` không lỗi.

### Cổng 5: nền tảng, kiểm lại ngay trước khi merge

Giữ nguyên các điều kiện đang có (không nháp, không xung đột, đủ phê duyệt, không còn thảo luận mở, merge kèm `headSha`), thêm: **có pipeline và đã xanh** đối với MR có code. MR tài liệu không cần pipeline.

App không tự phê duyệt MR. Dự án bắt buộc phê duyệt thì vẫn phải có người duyệt trên GitLab.

## 5. Quyết định phải giải thích được

Mỗi lượt review lưu một bản ghi, tạo một lần và không sửa:

```ts
interface RoutingDto {
  lane: "routine" | "human";
  change: "docs" | "tests" | "small-code" | "other";
  /** Mọi lý do, không chỉ lý do đầu tiên. */
  reasons: { code: string; text: string; files: string[] }[];
  outcome: "pass" | "changes_needed";
  action: "draft" | "comment" | "merge";
  policy: { framework: string; version: string };
  headSha: string;
}
```

- **Nhật ký merge** dùng lại `CommentPost` (`source: merge`), nối tới bản ghi trên qua `runId`: ai đọc lại cũng biết merge commit nào, theo luật phiên bản nào, vì sao.
- **Comment trên MR** ghi một dòng: "Thường quy: chỉ sửa tài liệu. App tự merge khi pipeline xanh." hoặc "Cần người review: đổi schema (`migrations/0007_customer_phone.sql`)."
- **Chuyển luồng bằng tay**: người dùng chuyển `routine` → `human` bất cứ lúc nào (dùng lại cờ "quan trọng"). Không có chiều ngược lại; muốn merge thì bấm Merge.
- **Nút dừng khẩn**: "Tạm dừng tự merge" cho mọi repo, đặt ngay ở danh sách MR.
- **Phản hồi**: nút "Xếp sai luồng" trên mỗi MR, là dữ liệu để chỉnh luật.

## 6. Cấu hình: một khái niệm, hai chỗ

Không thêm trang cài đặt mới. **Luật** thuộc framework (có phiên bản, dùng chung cho nhiều repo). **Mức tự động** thuộc từng repo.

```yaml
# framework.yaml
routing:
  routine: { docs: true, tests: true, smallCode: false }
  smallCode: { maxLines: 50, maxFiles: 5 }
  sensitive:                      # thêm vào danh sách có sẵn
    - { label: "Lõi tính giá", paths: ["src/pricing/**"] }
```

Ở repo, hai ô thay cho hai cài đặt rời "Đăng comment lên MR" và "Tự động merge":

| | Lựa chọn |
|---|---|
| MR thường quy | Chỉ lưu nháp · Tự comment · **Tự comment và merge** |
| MR cần người | Chỉ lưu nháp · Tự comment |

Bỏ trống thì theo framework. Chuyển đổi dữ liệu cũ:

| Cũ | Mới |
|---|---|
| `publishComments` có/không | Cả hai ô: tự comment / lưu nháp |
| `autoMerge` bật | Thường quy: comment và merge. **Siết lại**: MR cần người không còn tự merge |

`db push` từ chối xoá cột có dữ liệu, nên hai cột cũ được giữ thêm một phiên bản và chỉ đọc để chuyển đổi.

## 7. Giao diện

- **Danh sách MR**: mỗi dòng có nhãn luồng. Nhóm "Cần bạn" chỉ còn MR `human` và lượt lỗi; MR thường quy nằm ở nhóm "Tự xử lý" với trạng thái (đợi pipeline, đợi tác giả sửa).
- **Chi tiết MR**: thẻ "Vì sao" liệt kê từng lý do kèm file, và từng cổng đạt hay chưa.
- **Nhật ký**: lọc "App tự merge", mỗi dòng mở được bản ghi quyết định.
- **Cài đặt repo**: hai ô ở mục 6, kèm câu "Trong 30 ngày qua, X/Y MR của repo này sẽ tự merge", tính từ lịch sử.

## 8. Kiến trúc

Module mới `routing`, logic thuần: nhận dữ kiện, trả quyết định. Không gọi AI, không merge.

```
modules/routing/
  domain/change.ts      cổng 1: loại thay đổi
  domain/sensitive.ts   cổng 2: vùng nhạy cảm
  domain/decide.ts      ghép các cổng → lane, outcome, action, reasons
  api.ts                classify(files) · decide(facts, policy)
```

| Nơi | Thay đổi |
|---|---|
| `app/workflows/review-merge-request.ts` | `classify` trước AI, `decide` sau khi chấm điểm, lưu `RoutingDto` |
| `app/workflows/auto-merge.ts` | Đọc quyết định đã lưu, chỉ còn cổng 5. Bỏ luật riêng của nó |
| `app/pass.ts` | Giữ cho hiển thị điểm; không còn quyết định merge |
| `app/inbox-triage.ts` | Xếp nhóm theo luồng |
| `modules/reviewer` | Thêm `behavior` vào đầu ra |
| `modules/framework` | Mục `routing`, khoá vùng nền |
| `modules/repos` | Hai ô mới thay cho hai cột cũ |
| `modules/scm` | Trả thêm `fromFork` và trạng thái pipeline (`passed`, `none`…) |
| `modules/reviews` | Cột `routing` (JSON) trên `ReviewRun` |

`routing` không dùng lại `classifyMr`: hàm đó chọn sơ đồ để vẽ, nhận nhầm thì vô hại. Hai mục đích khác nhau thì để hai luật riêng; lỗi nhận nhầm `requirements.txt` vẫn nên sửa ở đó.

## 9. Lộ trình

| Bước | Nội dung | Tự merge? |
|---|---|---|
| **0. Vá ngay** | Tự merge hiện tại chặn thêm lỗi major và MR không có pipeline | Siết luật cũ |
| **1. Quan sát** | Module `routing`, lưu quyết định, hiện nhãn và lý do. Chưa đổi hành vi | Không đổi |
| **2. Tự comment** | Hai ô ở repo, comment theo luồng, nhóm "Tự xử lý" | Không đổi |
| **3. Tự merge tài liệu, test** | Auto-merge đọc quyết định mới, nút dừng khẩn | `docs`, `tests` |
| **4. Tự merge code nhỏ** | Bật `smallCode` cho repo đã đạt điều kiện | Thêm `small-code` |

**Golden set là cổng chuyển bước.** Mỗi case thêm nhãn `lane`, và hai chỉ số mới:

- **Rò rỉ**: MR cần người hoặc có lỗi mà bị cho tự merge. Phải bằng **0**, không có dung sai.
- **Độ phủ**: MR thường quy được nhận đúng là thường quy.

Cần thêm khoảng 10 case: tài liệu thuần, chỉ thêm test, sửa `AGENTS.md`, `requirements.txt`, test bị bớt assertion, migration giả dạng refactor, MR nhỏ cài lệnh cho AI, đổi điều kiện một dòng.

Sang bước 4 khi: rò rỉ bằng 0 qua 3 lần chạy lại, và ở bước quan sát có ít nhất 30 MR thật loại code nhỏ mà người review không thấy lỗi major nào AI bỏ sót.

## Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| AI bỏ sót lỗi trong code nhỏ | Giới hạn cỡ, bắt buộc có test và pipeline, tắt mặc định |
| Tác giả chia nhỏ MR để né người | Nhật ký lọc theo tác giả; vùng nhạy cảm không phụ thuộc cỡ |
| Tên file không lộ vùng nhạy cảm | Framework và `.asdlc.yml` khai báo thêm đường dẫn |
| Quá chặt nên ai cũng vẫn phải xem | Theo dõi độ phủ và nút "Xếp sai luồng", nới từng loại có số liệu |
| Ai gọi được API là merge được | Đã khoá: cần mã truy cập, chặn tên máy lạ và request từ trang khác |

## 10. Đã chốt

Cả ba đề xuất dưới đây đã được duyệt.

1. **Code nhỏ có được tự merge không?** Đề xuất: có, nhưng tắt mặc định và chỉ bật từng repo ở bước 4.
2. **Cập nhật phụ thuộc bản vá (patch) có phải thường quy không?** Đề xuất: không. Rủi ro chuỗi cung ứng nằm ngoài diff nên AI không thấy được.
3. **MR cần người có tự comment không?** Đề xuất: mặc định lưu nháp như hiện nay, mỗi repo tự bật.

## Tiến độ

**Bước 0, xong.** Tự merge hiện tại chặn thêm lỗi major, MR không có pipeline và MR không đọc được trạng thái pipeline.

**Bước 1, xong.** Module `routing`, `RoutingDto` lưu cùng mỗi lượt review, AI trả thêm `behavior`, nhãn ở danh sách MR và thẻ "Luồng xử lý" ở chi tiết. Khác với bản thiết kế:

- Chưa có trường `action`: nó chỉ có nghĩa khi có hành động (bước 2).
- Thêm `eligible`: đủ điều kiện thường quy kể cả khi framework chưa bật loại đó, để đếm được code nhỏ trong lúc `smallCode` còn tắt.
- Chưa sửa được mục `routing` trên giao diện framework; hiện mọi framework dùng mặc định, repo thêm vùng nhạy cảm qua `.asdlc.yml`.

**Bước 2, xong.** Hai ô "MR thường quy" và "MR cần người" ở cài đặt repo (chỉ lưu nháp / tự comment / theo framework) thay cho "Đăng comment lên MR"; giá trị cũ tự chuyển sang. Comment ghi lý do cần người. Nút "Xếp sai luồng?" và số liệu 30 ngày ở cài đặt repo. Khác với bản thiết kế:

- Không thêm nhóm "Tự xử lý" ở danh sách MR: nhóm "Đã comment" đã đúng vai trò đó. Thay vào đó sửa chỗ sai: MR cần người mà app đã tự comment thì vẫn nằm ở "Chờ bạn" cho tới khi bạn xác nhận đã xem.
- "Tự động merge" vẫn là ô riêng theo luật cũ đã siết. Bước 3 gộp nó vào ô "MR thường quy".

Golden set thêm nhãn `lane`, 8 case, chỉ số rò rỉ và độ phủ. Khi giả lập AI bị lừa hoàn toàn (không báo lỗi, luôn nói hành vi giữ nguyên), các MR chạm vùng nhạy cảm và MR làm yếu test vẫn không lọt. MR code nhỏ ngoài các vùng đó thì lọt được nếu AI bị lừa: đây là lý do `smallCode` tắt mặc định.

**Đã đo** với AI thật (24 case, một lần): không MR nào lọt, nhận đúng cả 3 MR thường quy, recall vẫn 100%. Chi tiết và giới hạn ở [EVALS.md](EVALS.md).
