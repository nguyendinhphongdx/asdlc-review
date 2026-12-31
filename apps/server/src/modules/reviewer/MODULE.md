# reviewer

## Trách nhiệm
Dựng prompt từ rubric + harness + diff, chạy provider AI (Claude CLI, Codex CLI, Gemini API (Google cloud), API tương thích OpenAI) và trả về `RawReview` đã kiểm tra schema và chuẩn hoá.

## API
- `review(ReviewRequest)` → `{ review, usage }`.
- `openShared(req)` → `SharedReview | null`: phiên dùng chung cho nhiều lượt `review` của cùng MR (xem Quyết định). Luôn `dispose()`.
- `providers()` → danh sách provider **tự mô tả** (`ProviderInfoDto`: kind cli/cloud, `capabilities`, `auth`, model gợi ý, `available`). `describe(id)` / `capabilities(id)` đọc mô tả không I/O.

`ReviewRequest` ngoài rubric/harness/diff còn nhận `notebook` (bộ nhớ repo), `notes` (ghi chú người về MR) và `previousRound` (góp ý vòng trước kèm trạng thái fixed/dismissed/open). Prompt đưa vào AI để kiểm tra lại thay vì bắt đầu từ đầu và không nêu lại mục đã bị bỏ qua. AI cũng trả `overview` theo khung `rubric.overview` (từng mục: text/bullets/verdict, giới hạn từ, hướng dẫn riêng); schema JSON sinh từ khung này.

`classify(files, title)` (T0, không gọi AI) chỉ **gợi ý** loại MR (`MrKind`); loại suy ra từ file (docs/test/deps/config) là `locked`, còn lại AI chốt cuối qua `mrKind` + `mrKindReason` (`resolveKind` kiểm giá trị, `review()` trả `mrKind`/`mrKindChanged`). Với loại cần sơ đồ (đổi luồng, tính năng mới, refactor, đổi API), prompt yêu cầu AI trả `blocks` (flow/architecture/sequence); `review()` trả thêm `blocks` đã làm sạch: bỏ bằng chứng trỏ tới file không có trong diff/cây repo, nút trùng, cạnh trỏ vào nút lạ, khối không được yêu cầu cho loại MR đó. Bảng "loại MR → khối" là `DEFAULT_VIEWS` (framework ghi đè ở bước O6).

`classify(files, title)` (T0, không gọi AI) chỉ **gợi ý** loại MR (`MrKind`); loại suy ra từ file (docs/test/deps/config) là `locked`, còn lại AI chốt cuối qua `mrKind` + `mrKindReason` (`resolveKind` kiểm giá trị, `review()` trả `mrKind`/`mrKindChanged`). Với loại cần sơ đồ (đổi luồng, tính năng mới, refactor, đổi API), prompt yêu cầu AI trả `blocks` (flow/architecture/sequence); `review()` trả thêm `blocks` đã làm sạch: bỏ bằng chứng trỏ tới file không có trong diff/cây repo, nút trùng, cạnh trỏ vào nút lạ, khối không được yêu cầu cho loại MR đó. Bảng "loại MR → khối" là `DEFAULT_VIEWS` (framework ghi đè ở bước O6).

### Review MR lớn theo khu vực (T2/T3/T4)
- `understand(req)` (T2): đọc code và mô tả thiết kế hiện tại của một khu vực (≤400 từ); app cache kết quả theo base + khu vực.
- `assessDesign(req)` (T3): đánh giá thiết kế toàn MR trên bản đồ khu vực + thiết kế hiện tại + digest diff → `DesignReviewDto` (verdict, mối quan tâm theo khu vực, khu vực cần soi kỹ, gợi ý tách MR). Dùng schema JSON riêng (`provider.run({ schema })`).
- `review({ focus })` (T4): chỉ review một khu vực (diff của khu vực, `designMap`, trọng tâm từ T3); không trả overview/sơ đồ/checklist. `review({ synthesis })`: lượt tổng hợp cuối, `diff` chỉ là digest, finding các khu vực nằm trong `staticFindings`; lượt này trả overview, sơ đồ, checklist và finding liên khu vực.
- Điều phối (thứ tự, song song, cache, gộp finding) nằm ở `app/workflows/review-areas.ts`, không ở module này.

## Sự kiện
Không phát, không nhận.

## Dữ liệu
Không có bảng.

## Port
Không cần port ngoài (I/O qua `infra/`: tiến trình CLI, HTTP).

## Quyết định
- AI chỉ trả findings; không bao giờ tự cho điểm.
- Agent CLI chạy trong worktree chỉ-đọc, chỉ cho phép Read/Grep/Glob, `permission-mode dontAsk`, chỉ nạp setting `project`; file có thể thực thi lệnh đã bị `workspace` gỡ.
- Prompt nêu SHA base/head của MR (`range`). Provider có `capabilities.shell` (Codex) nhận thêm lệnh `git diff base...head`; `git diff` trần chỉ so với working tree nên luôn trống. Codex trên Windows được nhắc đọc file bằng UTF-8 (`domain/codex-shell.ts`).
- Prompt coi diff/file repo là dữ liệu không tin cậy (chống prompt injection).
- Provider HTTP không có công cụ đọc repo: harness được nhồi đủ nội dung vào prompt.
- AI không giữ phiên giữa các vòng (`--no-session-persistence`): mọi "trí nhớ" đến từ bộ nhớ repo, ghi chú MR và `previousRound` trong prompt.
- Ngoại lệ trong **một lần review MR lớn**: `openShared(req)` nạp phần chung (rubric, harness, bộ nhớ, ghi chú, vòng trước) một lần vào một session gốc, rồi mỗi lượt T4 và lượt tổng hợp là một nhánh `--resume <gốc> --fork-session` (đã đo: ghi lại ~0,6k token thay vì ~24k mỗi lượt). Điều kiện để cache ăn: mọi nhánh dùng **cùng system prompt, model và `--json-schema`** (hướng dẫn riêng của lượt khu vực nằm ở user message, không ở system). `total_cost_usd` của session resume cộng dồn cả gốc nên module trừ ra. Transcript chứa code của MR nên `dispose()` xoá mọi session đã tạo (id đặt trước khi spawn); bắt buộc gọi trong `finally`. Không có `openShared` (provider khác, hoặc `REVIEW_SHARED_SESSION=false`) thì mỗi lượt chạy độc lập như cũ; fork lỗi do CLI không tìm thấy session thì lượt đó tự chạy độc lập, lỗi khác không chạy lại (tránh tốn gấp đôi).
- Prompt luôn gồm phần chung (`buildSharedContext`) đứng trước phần riêng của lượt (`buildTaskPrompt`): provider API (OpenAI/Gemini) không có session nhưng prefix cache chỉ ăn được đoạn đầu trùng nhau.
- Thử lại một lần khi JSON sai schema; lỗi hạ tầng (CLI, mạng) không thử lại ở đây.

## Provider tự mô tả (quy ước mở rộng)
Mỗi provider khai báo một `ProviderDescriptor` cạnh bản cài đặt (`infra/*.ts`): `capabilities` (review, chat, repoAccess, shell, chatTools, images), `auth` (`none` hoặc `apiKey{keyId, envName, optional}`) và `models` gợi ý. Code khác **không so tên provider** mà đọc khả năng: prompt đưa harness vào hay để agent tự đọc theo `repoAccess`; chat mở công cụ theo `chatTools`; ảnh theo `images`.

**Gemini API** (`infra/gemini-api.ts`): lượt review gửi schema qua `responseJsonSchema` (API từ chối thì bỏ schema và nhớ cho model đó), `maxOutputTokens` 65 536 (bị từ chối thì hạ 32 768), thử lại 429 tạm thời/5xx/lỗi mạng với độ trễ tăng dần (hết hạn mức tháng/ngày thì không thử lại), phản hồi rỗng kiểu `MALFORMED…` gọi lại một lần, JSON bị cắt (`MAX_TOKENS`) báo rõ thay vì lỗi JSON khó hiểu, hỗ trợ `signal` để nút Dừng huỷ được lượt đang chờ. Token tính cả phần suy luận (đầu ra) và tách phần cache khỏi đầu vào.

**Đọc phản hồi review** (`parseReviewLenient`): một mục sai (finding, checklist, tổng quan, sơ đồ) bị bỏ và đếm lại thay vì làm hỏng cả lượt; sửa sai lệch nhỏ (mức độ đồng nghĩa/viết hoa, số dạng chuỗi, độ tin cậy 0–100, dấu phẩy thừa). Quá nửa số finding sai thì coi là phản hồi hỏng và thử lại.

**Chat bằng Codex CLI** (`ask` trong `infra/codex-cli.ts`): `codex exec --json` chỉ-đọc, `approval_policy="never"`, bỏ `~/.codex/config.toml` (`--ignore-user-config`) để plugin/MCP riêng của người dùng không lọt vào chat. Tool của app gắn bằng `-c mcp_servers.<tên>.url=…` kèm `default_tools_approval_mode="approve"` (thiếu cờ này mọi lần gọi tool bị từ chối vì exec không hỏi được). Ảnh truyền bằng `-i`. Luồng sự kiện đọc ở `domain/codex-events.ts`; Codex không báo chi phí nên `costUsd` là null, token lấy từ `turn.completed`.
Thêm provider mới = viết `infra/<tên>.ts` (provider + descriptor) và thêm một dòng vào `registry` ở `api.ts`. Cài đặt (`providerModels`, `aiRoles`), ô nhập khoá (`/api/ai-keys/:keyId`) và giao diện chọn provider/model tự có, không cần thêm khoá cài đặt hay sửa web.

- `answerThreads`: trả lời người đã phản hồi trong luồng góp ý (`fixed` / `accept` / `keep`), kèm đoạn code hiện tại.
- `extractRules`: rút luật kiểm tra được từ file hướng dẫn; `review` nhận `repoRules` và đòi một mục checklist cho từng luật.
