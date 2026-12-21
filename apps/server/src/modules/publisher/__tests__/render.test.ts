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
  it("summary có marker, điểm và finding", () => {
    const md = api.renderSummary(report);
    assert.ok(md.includes(api.summaryMarker));
    assert.ok(md.includes("72.5/100"));
    assert.ok(md.includes("Trùng lặp util"));
    assert.ok(md.includes("<details>"));
  });
  it("inline chỉ chọn finding đủ mức nghiêm trọng", () => {
    const inl = api.renderInline(report, { minSeverity: "major", max: 5 });
    assert.equal(inl.length, 1);
    assert.equal(inl[0]!.line, 10);
  });
  it("comment gọn: phần nhìn thấy chỉ có tóm tắt ngắn và tối đa 5 việc cần sửa, chi tiết nằm trong mục thu gọn", () => {
    const many: ReviewReport = {
      ...report,
      summary: "Câu một. Câu hai. Câu ba rất dài không nên hiện ở phần đầu.",
      findings: [
        ...Array.from({ length: 8 }, (_, i) => ({ category: "x", ruleId: "COR-01", severity: (i < 2 ? "blocker" : "major") as "blocker" | "major", kind: "issue" as const, title: `Lỗi số ${i + 1}`, file: `src/f${i}.ts`, lineStart: i + 1, why: "lý do dài", suggestion: "Sửa như sau. Câu thứ hai không hiện.", confidence: 0.9, source: "ai" as const, deduction: 10 })),
        report.findings[1]!,
      ],
    };
    const md = api.renderSummary(many);
    const [visible] = md.split("<details>");
    assert.ok(visible!.includes("Câu hai.") && !visible!.includes("Câu ba"));
    assert.equal((visible!.match(/^\d+\. /gm) ?? []).length, 5);
    assert.ok(visible!.includes("…và 3 vấn đề khác"));
    assert.ok(visible!.includes("↳ Sửa như sau.") && !visible!.includes("Câu thứ hai"));
    assert.ok(!visible!.includes("lý do dài"), "phần Vì sao phải nằm trong chi tiết");
    assert.ok(md.includes("<summary>Chi tiết các vấn đề (8)</summary>") && md.includes("lý do dài"));
    assert.ok(md.includes("<summary>Tóm tắt</summary>") && md.includes("Câu ba rất dài"));
    assert.match(visible!, /Tổng cộng:.*🛑 2.*🟠 6.*🟡 1/);
  });
  it("không có vấn đề nặng thì ghi rõ và không có mục chi tiết vấn đề", () => {
    const md = api.renderSummary({ ...report, findings: [] });
    assert.ok(md.includes("Không phát hiện vấn đề"));
    assert.ok(!md.includes("Chi tiết các vấn đề"));
  });
});
