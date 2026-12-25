import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parsePlan } from "../domain/plan.js";
import { computeMonths, computeStats } from "../domain/stats.js";
import { computeIssues, computeMrs, followUp } from "../domain/profile.js";
import type { HistoryFinding, HistoryMr } from "../ports.js";

const f = (ruleId: string, extra: Partial<HistoryFinding> = {}): HistoryFinding => ({ ruleId, category: "x", severity: "major", kind: "issue", title: `lỗi ${ruleId}`, file: "a.ts", feedback: null, why: "vì sao", suggestion: null, evidence: "x = 1", ...extra });
const mr = (iid: number, ...runs: HistoryFinding[][]): HistoryMr => ({
  iid, title: `mr ${iid}`, webUrl: "u", repoName: "r", state: "opened", openedAt: new Date(Date.UTC(2026, 0, iid)), mergedAt: null,
  runs: runs.map((findings, i) => ({ id: `r${iid}-${i}`, headSha: `h${i}`, createdAt: new Date(Date.UTC(2026, 0, iid, i)), score: 70, findings })),
});

describe("hồ sơ thành viên", () => {
  const history = [mr(1, [f("A"), f("A")]), mr(2, [f("A"), f("B", { severity: "blocker" })]), mr(3, [f("C", { feedback: "disagree" })]), mr(4, [f("Q", { kind: "question" })])];
  it("đếm theo số MR mắc, bỏ câu hỏi và finding bị phản đối, thấy lỗi đã giảm", () => {
    const issues = computeIssues(history);
    assert.deepEqual(issues.map((i) => [i.key, i.mrCount, i.trend]), [["A", 2, "better"], ["B", 1, "better"]]);
    assert.equal(issues[0]!.examples[0]!.iid, 2);
  });
  it("vấn đề còn vướng lấy theo lần review mới nhất", () => {
    assert.equal(computeMrs([mr(1, [f("A")], [])])[0]!.openHeavy, 0);
    assert.equal(computeMrs([mr(1, [], [f("A"), f("B", { feedback: "fixed" })])])[0]!.openHeavy, 1);
  });
  it("theo dõi kế hoạch chỉ tính MR sau ngày lập", () => {
    const r = followUp(history, new Date(Date.UTC(2026, 0, 1, 12)), [{ key: "A", title: "a", why: "", actions: [], signal: "" }]);
    assert.deepEqual([r.mrs, r.focus[0]!.seen], [3, 1]);
  });
  it("chỉ số: đạt tốt, phải review lại, thời gian merge; chạy lại cùng commit không tính", () => {
    const merged = (iid: number, hours: number) => ({ ...mr(iid, []), mergedAt: new Date(Date.UTC(2026, 0, iid, hours)) });
    const sameHead = mr(3, [], []);
    sameHead.runs[1]!.headSha = sameHead.runs[0]!.headSha;
    const good = mr(4, [], []);
    good.runs[0]!.score = 80;
    const s = computeStats([merged(1, 2), merged(2, 10), sameHead, good]);
    assert.deepEqual([s.mrs, s.good, s.reReviewed, s.merged, s.medianHoursToMerge, s.avgScore], [4, 1, 1, 2, 6, 72.5]);
  });
  it("theo tháng: giữ cả tháng trống", () => {
    const months = computeMonths([mr(1, [])], new Date(2026, 2, 15), 3);
    assert.deepEqual(months.map((m) => [m.month, m.mrs]), [["2026-01", 1], ["2026-02", 0], ["2026-03", 0]]);
  });
  it("bỏ key AI tự bịa", () => {
    const p = parsePlan('```json\n{"summary":"s","focus":[{"key":"Z","title":"t","why":"w","actions":["a"]}],"insights":[{"key":"A","assessment":"x","advice":"y"},{"key":"Z","assessment":"x","advice":"y"}]}\n```', new Set(["A"]));
    assert.equal(p.focus[0]!.key, null);
    assert.deepEqual(p.insights.map((i) => i.key), ["A"]);
  });
});
