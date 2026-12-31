# Kế hoạch: đồng bộ dữ liệu giữa nhiều máy (kiểu git)

Trạng thái: **đã làm, chưa thử với GitHub/GitLab thật**. Mục tiêu: làm tiếp trên máy khác mà không mất lịch sử, không comment/merge trùng, thao tác nhìn là hiểu (đồ thị phiên bản như git graph). Đối tượng: **một người, nhiều máy**. Cả team dùng cùng lúc là bài toán khác (server chung), ngoài phạm vi.

## 1. Cách dùng

1. Cài đặt → Đồng bộ: dán địa chỉ một repo **riêng tư** (GitHub/GitLab), đặt **mật khẩu đồng bộ**.
2. Máy A làm việc; app tự push sau mỗi lượt review (tắt được) và khi bấm **Push**.
3. Máy B: nhập cùng repo + mật khẩu → **Pull** → có lại toàn bộ lịch sử. Token nhập một lần trên máy B.
4. Hai máy cùng có thay đổi → **Trộn**; chỉ hỏi khi cả hai sửa cùng một thứ.

## 2. Đẩy gì, giữ gì

| Đồng bộ | Giữ trên máy |
|---|---|
| Repo đăng ký, MR, lượt review, finding, điểm, usage, comment đã đăng, cờ quan trọng | Token, API key, webhook secret (`Secret`) |
| Thành viên, danh tính, kế hoạch cải thiện | Hàng đợi (`QueueJob`), nhật ký webhook |
| Bộ nhớ, ghi chú, chat agent, luật repo | Bản clone, thư mục tạm, cache bản đồ thiết kế |
| Framework tuỳ biến, cài đặt chung | Cài đặt theo máy: `workDir`, `triggerMode`, `pollIntervalMin`, `autoReviewQuietMin` |

## 3. Định dạng trên repo

- Mỗi phiên bản = **manifest** (không mã hoá, không chứa nội dung) + **gói dữ liệu** (nén, mã hoá).
- Manifest: `id`, `parents[]` (1 cha, 2 nếu là trộn), tên máy, thời điểm, phiên bản app/schema, tóm tắt thay đổi (+N review, +M comment), checksum, máy đang giữ quyền chạy.
- Nhánh `main` chứa manifest (lịch sử đầy đủ để vẽ đồ thị). Mỗi gói dữ liệu nằm ở ref riêng `refs/asdlc/data/<id>`; chỉ giữ **10 bản gần nhất** + bản gốc chung cần cho trộn, ref cũ bị xoá nên repo không phình. Gói > 50 MB thì chia mảnh.
- Mã hoá: AES-256-GCM, khoá sinh bằng scrypt từ mật khẩu. **Mất mật khẩu là mất dữ liệu trên repo** (nói rõ khi đặt).
- Push theo kiểu git: chỉ fast-forward; bị từ chối thì phải pull trước.

## 4. Trộn: so ba bên

Mỗi máy giữ bản đã đồng bộ gần nhất (**gốc chung**). So `gốc ↔ máy này ↔ trên repo` theo từng bản ghi, nên phát hiện được cả thêm, sửa, xoá mà **không cần thêm cột thời điểm sửa hay đánh dấu xoá** vào schema.

| Gốc → máy này | Gốc → repo | Kết quả |
|---|---|---|
| Không đổi | Đổi/xoá/thêm | Lấy của repo |
| Đổi/xoá/thêm | Không đổi | Giữ của máy |
| Đổi giống nhau | Đổi giống nhau | Gộp, không hỏi |
| Đổi khác nhau | Đổi khác nhau | **Hỏi** (so từng trường) |
| Xoá | Sửa | **Hỏi** |

- **Khoá tự nhiên** để nhận ra cùng một thứ tạo ở hai máy: repo `(platform, fullPath)`, MR `(repo, iid)`, thành viên `(platform, username)`, luật `(repo, path, hash)`. Khi gộp phải **ánh xạ lại ID** ở mọi bảng tham chiếu (`repositoryId`, `repoId`, `mrId`, `memberId`, `runId`, `frameworkId`).
- Lượt review và finding chỉ thêm mới; hai máy review cùng commit thì giữ cả hai.
- Áp kết quả trong **một transaction**, sau khi đã sao lưu file DB. Lỗi thì giữ nguyên bản cũ.
- Chờ hàng đợi rảnh mới pull/trộn. App cũ hơn schema của gói thì từ chối và yêu cầu cập nhật.

## 5. Quyền chạy (tránh comment và merge trùng)

- Manifest mới nhất ghi **một máy đang chạy**. Chỉ máy đó tự review, tự comment, tự merge. Máy khác vẫn xem và bấm tay được.
- Đổi máy bằng nút **Chuyển sang máy này** (push một manifest mới).
- Máy đang chạy fetch manifest trước mỗi vòng poll và **ngay trước khi merge**. Không fetch được thì không tự merge.

## 6. Kiến trúc (theo micro-module)

| Phần | Vai trò |
|---|---|
| `modules/sync` (mới) | Mã hoá, định dạng gói, remote git, bộ máy so ba bên (thuần, không biết bảng nào). Bảng riêng `prisma/schema/sync.prisma`: trạng thái đồng bộ, xung đột chờ xử lý |
| `ports.ts` của `sync` | `SyncSource { name, naturalKey, refs, dump(), apply() }` |
| Mỗi module có dữ liệu | Lộ `dump/apply` cho bảng của mình |
| `app/adapters/sync-*` | Ghép các nguồn, thứ tự áp dụng theo tham chiếu |
| `web/features/sync` | Đồ thị phiên bản, xung đột, cài đặt |

## 7. Giao diện

**Thanh đầu trang:** huy hiệu trạng thái, bấm vào mở trang Đồng bộ: `Đã đồng bộ` · `↑2 chưa đẩy` · `↓1 có bản mới` · `Cần trộn` · `Lỗi`.

**Trang Đồng bộ:**
- Nút chính đổi theo trạng thái (Push / Pull / Trộn), không bắt người dùng tự nghĩ nên bấm gì.
- **Đồ thị phiên bản**: mỗi máy một làn, một màu; nút trộn nối hai làn; nhãn `máy này`, `trên repo`, `đang chạy`.
- Bấm một phiên bản: thay đổi gồm những gì, nút **Khôi phục bản này** (tạo phiên bản mới, không xoá lịch sử), tải bản sao lưu. Bản đã dọn gói dữ liệu vẫn hiện nhưng không khôi phục được (nói rõ).
- **Xung đột**: danh sách; mỗi mục hai cột "Máy này" / "Máy kia", tô trường khác nhau; chọn từng mục hoặc "lấy tất cả bên này". Chưa chọn hết thì chưa áp dụng gì.
- Trước mọi thao tác ghi đè: nêu sẽ mất gì và nơi lưu bản sao lưu.

## 8. Lộ trình

Mỗi chặng dùng được và phát hành được riêng.

| Chặng | Làm gì | Xong khi |
|---|---|---|
| **1. Nền dữ liệu** | `dump/apply` từng module, khoá tự nhiên, sao lưu/khôi phục ra file mã hoá | Xuất từ DB A, nhập vào DB trống B: mọi trang hiện giống nhau (test tự động) |
| **2. Push / Pull / Lịch sử** | Remote git, manifest, mật khẩu, trang Đồng bộ dạng danh sách; lệch nhau thì chọn một bên | Hai thư mục dữ liệu + một repo giả cục bộ: push, pull, từ chối push cũ, khôi phục |
| **3. Đồ thị phiên bản** | Đồ thị nhiều làn, chi tiết phiên bản, huy hiệu đầu trang | Vẽ đúng các ca rẽ nhánh và trộn; dùng được bằng bàn phím |
| **4. Trộn và xung đột** | So ba bên, ánh xạ ID, màn hình chọn | Test từng dòng bảng ở mục 4; chạy trộn hai lần cho cùng kết quả |
| **5. Quyền chạy và tự động** | Một máy chạy, tự push/pull, thông báo | Máy không giữ quyền không đăng comment, không merge |

## 9. Rủi ro

| Rủi ro | Cách chặn |
|---|---|
| Trộn sai làm hỏng dữ liệu | Sao lưu trước mỗi lần, một transaction, kiểm tham chiếu sau khi trộn |
| Thêm bảng/cột mà quên đồng bộ | Test so danh sách model trong schema với danh sách nguồn đồng bộ và danh sách cố ý bỏ qua |
| Gói quá lớn (nhật ký hoạt động) | Đo ở chặng 1; nếu cần thì bỏ `activity` của lượt cũ khỏi gói |
| Repo đồng bộ bị công khai | Kiểm tra quyền riêng tư khi kết nối; dữ liệu luôn mã hoá |
| Hai máy giành quyền chạy khi mất mạng | Máy không xác nhận được quyền thì không tự merge |

## Đã làm, khác với kế hoạch ở trên

- Gốc chung để trộn (base) lưu trên từng máy (`<dataDir>/sync/base.bin`, mã hoá), không nằm trên repo.
- Đăng nhập repo: token riêng nhập ở trang Đồng bộ (cất mã hoá trên máy); không có thì dùng token GitHub/GitLab đã cấu hình (đúng máy chủ) hoặc đăng nhập git sẵn có (SSH key, credential helper).
- Trạng thái MR đổi do poll không tính là thay đổi cần đẩy.
- Chưa thử với GitHub/GitLab thật; mới thử bằng hai thư mục dữ liệu và một bare repo cục bộ.
- Tự đồng bộ: mỗi 2 phút lấy bản mới nếu máy này không đổi gì; có thay đổi (kể cả review mới) thì đẩy theo chu kỳ chọn trên từng máy, mặc định 10 phút. Cả hai cùng đổi thì chờ người dùng trộn.
