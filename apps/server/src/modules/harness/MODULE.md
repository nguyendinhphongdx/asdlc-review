# harness

## Trách nhiệm
Tìm, phân loại, xếp hạng và nạp (theo ngân sách ký tự) mọi tài liệu quy trình/quy tắc của một repo đã checkout: README, AGENTS.md, CLAUDE.md, rules, subagent, skill, tài liệu kiến trúc/tính năng, cấu hình lint.

## API
- `coverage({discovered, contents, repoConfig})` → `HarnessReportDto`: điểm độ phủ 0–100, tất định, chỉ để gợi ý (công thức: docs/HARNESS.md).
- `readRepoConfig(dir, { ref? })` → nội dung thô `.asdlc.yml` (tại `ref` nếu có) hoặc `null`.
- `rules`: đọc/ghi kho luật của repo; `toRules`/`appliesTo` chuẩn hoá và lọc luật theo file thay đổi. Việc gọi AI để rút luật do `app/` ghép.
- `load(dir, { changedFiles, budgetChars, extraDocGlobs?, ref? })` → `{ files, discovered, tree, totalFiles }`.

## Sự kiện
Không phát, không nhận.

## Dữ liệu
`HarnessRuleFile` (luật rút từ từng phiên bản file, khoá theo mã băm) và `HarnessRuleOff` (luật người dùng đã tắt). Ngoài ra chỉ đọc thư mục checkout.

## Port
Không cần port.

## Quyết định
- Review truyền `ref` = commit nhánh đích: tác giả MR không tự sửa luật cho MR của mình.
- Không hiểu nội dung `.asdlc.yml` (việc của `framework`); chỉ đưa nội dung thô.
- Ưu tiên: asdlc > AGENTS/CLAUDE > rules > README > docs kiến trúc > docs khác > skills/agents > config. CLAUDE.md lồng nhau trên đường dẫn file thay đổi được cộng điểm, thư mục khác bị trừ.
- `.asdlc.yml` nên đọc tại commit gốc của nhánh đích (đã merge), vì bản trong MR do chính tác giả viết và có thể bị chỉnh để lách chấm điểm.
