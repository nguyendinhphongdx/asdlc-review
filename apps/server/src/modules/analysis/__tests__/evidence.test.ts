import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createAnalysisModule } from "../index.js";

const api = createAnalysisModule();
const file = ["class Run {", "  @Column({ nullable: true })", "  schedulerRunId?: string;", "  apiKey = \"sk_live_1234567890abcdef\";", "}"].join("\n");

describe("anchorEvidence", () => {
  it("lấy code từ file, sửa lại số dòng AI ghi sai, bỏ thụt lề chung", () => {
    const a = api.anchorEvidence(file, { evidence: "@Column({ nullable: true })\nschedulerRunId?: string;", lineStart: 5 });
    assert.deepEqual([a.found, a.lineStart, a.lineEnd], [true, 2, 3]);
    assert.equal(a.snippet, "@Column({ nullable: true })\nschedulerRunId?: string;");
  });
  it("trích dẫn không có trong file → found=false", () => {
    assert.equal(api.anchorEvidence(file, { evidence: "await repo.insertScheduled(run);", lineStart: 2 }).found, false);
  });
  it("không có trích dẫn thì cắt theo số dòng", () => {
    assert.equal(api.anchorEvidence(file, { lineStart: 3 }).snippet, "schedulerRunId?: string;");
  });
  it("che giá trị trông như bí mật trước khi trích", () => {
    const a = api.anchorEvidence(file, { lineStart: 4 });
    assert.ok(a.snippet?.includes("***") && !a.snippet.includes("sk_live"));
  });
});
