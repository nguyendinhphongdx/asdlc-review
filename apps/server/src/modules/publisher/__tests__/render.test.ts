import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ReviewReport } from "@mrd/contracts";
import { createPublisherModule } from "../index.js";

const report: ReviewReport = {
  mr: { title: "t", iid: 1, webUrl: "u", author: "a", sourceBranch: "s", targetBranch: "m", headSha: "abcdef123456" },
  score: { total: 72.5, rawTotal: 72.5, grade: "C", verdict: "request_changes", gates: [], categories: [{ category: "x", name: "X", weight: 10, score: 80, deduction: 20, findings: 1 }], deductions: [12, 4] },
  summary: "Tóm tắt", intent: "ý định", strengths: ["tốt"],
  findings: [
    { category: "x", ruleId: "ARC-03", severity: "major", kind: "issue", title: "Trùng lặp util", file: "src/a.ts", lineStart: 10, why: "đã có sẵn", confidence: 0.9, source: "ai", deduction: 12, question: "Sao không dùng lại?" },
    { category: "x", ruleId: "CON-01", severity: "minor", kind: "issue", title: "Tên chưa chuẩn", file: "src/b.ts", lineStart: 3, why: "", confidence: 0.9, source: "ai", deduction: 4 },
  ],
  stats: { filesChanged: 2, additions: 10, deletions: 1, durationSec: 30 }, harnessFiles: ["CLAUDE.md"], frameworkLabel: "ASDLC 1.0.0", provider: "claude-cli", language: "vi",
};

describe("publisher", () => {
  const api = createPublisherModule();
  it("summary có marker và finding; không có điểm, emoji, mã rule hay bảng", () => {
    const md = api.renderSummary(report);
    assert.ok(md.includes(api.summaryMarker));
    assert.ok(md.includes("Trùng lặp util") && md.includes("AI reviewer"));
    assert.ok(!md.includes("72.5") && !md.includes("ARC-03") && !md.includes("|--") && !/[🛑🔴🟠🟡⚪✅❌💬⚠️]/u.test(md));
  });
  it("inline chỉ chọn finding đủ mức nghiêm trọng", () => {
    const inl = api.renderInline(report, { minSeverity: "major", max: 5 });
    assert.equal(inl.length, 1);
    assert.equal(inl[0]!.line, 10);
  });
  const item = (i: number, severity: "blocker" | "major" | "minor") => ({ category: "x", ruleId: "COR-01", severity, kind: "issue" as const, title: `Lỗi số ${i}`, file: `src/f${i}.ts`, lineStart: i, why: `lý do ${i}`, evidence: `const a${i} = 1;`, suggestion: `Sửa chỗ ${i}`, confidence: 0.9, source: "ai" as const, deduction: 10 });
  it("nêu đủ mọi vấn đề kèm lý do, code dẫn chứng, đề xuất và mời phản biện", () => {
    const md = api.renderSummary({ ...report, summary: "Câu một. Câu hai. Câu ba.", findings: [...Array.from({ length: 8 }, (_, i) => item(i + 1, i < 2 ? "blocker" : "major")), item(9, "minor")] });
    const [visible] = md.split("<details>");
    assert.ok(visible!.includes("Câu ba."));
    for (let i = 1; i <= 8; i++) assert.ok(visible!.includes(`**${i}. [${i <= 2 ? "Blocker" : "Major"}] Lỗi số ${i}**`) && visible!.includes(`const a${i} = 1;`) && visible!.includes(`Đề xuất: Sửa chỗ ${i}.`));
    assert.ok(visible!.includes("**9. Lỗi số 9**") && visible!.includes("lý do 9.") && !visible!.includes("const a9"), "góp ý nhỏ đọc được ngay, code thu gọn");
    assert.ok(md.includes("```ts\nconst a9 = 1;\n```") && md.includes("trả lời ngay dưới đây") && md.includes("- tốt"));
  });
  it("phân biệt rõ blocker và major: đếm theo mức, nhãn ở từng mục và comment theo dòng", () => {
    const md = api.renderSummary({ ...report, findings: [item(1, "major"), item(2, "blocker"), item(3, "minor")] });
    assert.ok(md.includes("Có 2 chỗ nên sửa trước khi merge (1 blocker, 1 major):") && md.includes("**1. [Blocker] Lỗi số 2**") && md.includes("**3. Lỗi số 3**"));
    assert.ok(api.renderSummary(report).includes("(1 major, không có blocker):"));
    assert.ok(api.renderInline(report, { minSeverity: "major", max: 1 })[0]!.body.includes("**[Major] Trùng lặp util**"));
  });
  it("quá giới hạn nền tảng thì rút gọn góp ý nhỏ, không mất mục nào", () => {
    const md = api.renderSummary({ ...report, findings: Array.from({ length: 100 }, (_, i) => ({ ...item(i + 1, "minor"), why: "x".repeat(700) })) });
    assert.ok(md.length < 60_000 && md.includes("Lỗi số 100"));
  });
  it("link tới đúng dòng ở commit đã review, đúng dạng GitLab và GitHub", () => {
    const at = (webUrl: string) => api.renderSummary({ ...report, mr: { ...report.mr, webUrl } });
    assert.ok(at("https://git.example.com/g/p/-/merge_requests/1").includes("(https://git.example.com/g/p/-/blob/abcdef123456/src/a.ts#L10)"));
    assert.ok(at("https://github.com/o/r/pull/1").includes("(https://github.com/o/r/blob/abcdef123456/src/a.ts#L10)"));
  });
  it("code chứa ``` không thoát ra khỏi khối trích", () => {
    const md = api.renderInline({ ...report, findings: [{ ...report.findings[0]!, evidence: "const s = \"```\";" }] }, { minSeverity: "major", max: 1 })[0]!.body;
    assert.ok(md.includes("````ts\n"));
  });
  it("chưa chắc thì nói từ đầu đoạn, không chêm ở cuối", () => {
    const body = api.renderInline({ ...report, findings: [{ ...report.findings[0]!, confidence: 0.5 }] }, { minSeverity: "major", max: 1 })[0]!.body;
    assert.ok(body.includes("Mình chưa chắc, bạn kiểm tra lại giúp: đã có sẵn."));
  });
  it("không có vấn đề thì nói rõ", () => {
    const md = api.renderSummary({ ...report, findings: [] });
    assert.ok(md.includes("không thấy vấn đề"));
    assert.ok(!md.includes("<details>") && !md.includes("trả lời ngay dưới đây"));
  });
});
