import assert from "node:assert/strict";
import { test } from "node:test";
import type { RuleCheckDto } from "@mrd/contracts";
import { canBuildOn, carryOverFindings, incrementalSummary, mergeChecks } from "../workflows/incremental.js";

const f = (o: Record<string, unknown>) => ({ source: "ai", category: "logic", ruleId: "LG-01", severity: "major", kind: "issue", title: "t", file: "a.ts", lineStart: 1, lineEnd: 1, why: "", evidence: null, suggestion: null, question: null, confidence: 0.8, feedback: null, ...o }) as never;

test("carryOver giữ finding AI của file không đổi, bỏ file đã đổi/đã xong/không đồng ý/static", () => {
  const out = carryOverFindings(
    [f({ file: "a.ts" }), f({ file: "b.ts", title: "b" }), f({ file: "c.ts", feedback: "fixed" }), f({ file: "d.ts", feedback: "disagree" }), f({ file: "e.ts", source: "static" }), f({ file: null, title: "chung" })],
    new Set(["a.ts"]),
  );
  assert.deepEqual(out.map((x) => x.title), ["b", "chung"]);
});

test("mergeChecks: giữ pass/na cũ, bỏ fail/unchecked, kết quả mới ghi đè", () => {
  const mk = (ruleId: string, status: RuleCheckDto["status"]) => ({ ruleId, status, note: "" }) as RuleCheckDto;
  const out = mergeChecks([mk("A", "pass"), mk("B", "fail"), mk("C", "unchecked"), mk("D", "na")], [{ ruleId: "A", status: "fail", note: "x" }]);
  assert.deepEqual(out.map((c) => `${c.ruleId}:${c.status}`).sort(), ["A:fail", "D:na"]);
});

test("canBuildOn yêu cầu cùng framework/phiên bản và head khác", () => {
  const prev = { headSha: "p", frameworkId: "fw", frameworkVersion: "1" };
  assert.equal(canBuildOn(prev, { id: "fw", version: "1" }, "h"), true);
  assert.equal(canBuildOn(prev, { id: "fw", version: "2" }, "h"), false);
  assert.equal(canBuildOn(prev, { id: "fw", version: "1" }, "p"), false);
  assert.equal(canBuildOn(null, { id: "fw", version: "1" }, "h"), false);
});

test("incrementalSummary nêu lỗi nặng còn mở ngoài phần mới trước nhận định về phần mới", () => {
  const base = { sinceSha: "86eb42f5aaaa", files: ["ci.yml"], text: "Không thấy lỗi.", language: "vi" };
  const findings = [f({ title: "A" }), f({ title: "B", severity: "blocker" }), f({ title: "nhỏ", severity: "minor" }), f({ title: "hỏi", kind: "question" }), f({ title: "mới", file: "ci.yml" })];
  assert.equal(incrementalSummary({ ...base, findings }), "Ngoài phần mới, MR còn 2 vấn đề nặng chưa xử lý: B (blocker); A (major).\n\nPhần mới từ commit `86eb42f5` (1 file): Không thấy lỗi.");
  assert.equal(incrementalSummary({ ...base, findings: [] }), "Phần mới từ commit `86eb42f5` (1 file): Không thấy lỗi.");
  assert.match(incrementalSummary({ ...base, findings: ["1", "2", "3", "4"].map((title) => f({ title })) }), /và 1 chỗ khác/);
});
