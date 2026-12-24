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
  it("phần nhìn thấy: nhận xét ngắn và tối đa 5 chỗ nên sửa; giải thích và code nằm trong mục thu gọn", () => {
    const many: ReviewReport = {
      ...report,
      summary: "Câu một. Câu hai. Câu ba rất dài không nên hiện.",
      findings: [
        ...Array.from({ length: 8 }, (_, i) => ({ category: "x", ruleId: "COR-01", severity: (i < 2 ? "blocker" : "major") as "blocker" | "major", kind: "issue" as const, title: `Lỗi số ${i + 1}`, file: `src/f${i}.ts`, lineStart: i + 1, why: "lý do dài", evidence: "const a = 1;", suggestion: "Sửa như sau.", confidence: 0.9, source: "ai" as const, deduction: 10 })),
        report.findings[1]!,
      ],
    };
    const md = api.renderSummary(many);
    const [visible] = md.split("<details>");
    assert.ok(visible!.includes("Câu hai.") && !visible!.includes("Câu ba"));
    assert.equal((visible!.match(/^\d+\. /gm) ?? []).length, 5);
    assert.ok(visible!.includes("lý do dài.") && !visible!.includes("const a = 1;"), "vấn đề đọc được ngay, code thu gọn");
    assert.ok(md.includes("```ts\nconst a = 1;\n```"));
    assert.ok(md.includes("<summary>Góp ý khác (4)</summary>"));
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
    assert.ok(!md.includes("<details>"));
  });
});
