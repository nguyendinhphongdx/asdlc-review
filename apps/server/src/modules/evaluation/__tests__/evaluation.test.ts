import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import type { ExpectedDefect, GoldenCase, Label } from "../domain/case.js";
import { assign, judge, matchesLabel, type ObservedFinding } from "../domain/match.js";
import { aggregate, judgeAttempt, type Attempt } from "../domain/metrics.js";
import { compare, incompleteReasons, renderReport, toBaseline, type EvaluationReport } from "../domain/report.js";
import { createEvaluationModule } from "../index.js";

const label = (o: Partial<Label> = {}): Label => ({ id: "race", title: "Race", files: ["a.ts"], rules: ["COR-04"], keywords: ["race|đồng thời"], line: 10, ...o });
const expected = (o: Partial<ExpectedDefect> = {}): ExpectedDefect => ({ ...label(), level: "code", minSeverity: "major", ...o });
const finding = (o: Partial<ObservedFinding> = {}): ObservedFinding => ({ source: "ai", kind: "issue", severity: "major", ruleId: null, title: "Có race", file: "a.ts", line: 10, why: "", question: null, suggestion: null, ...o });
const golden = (o: Partial<GoldenCase> = {}): GoldenCase => ({
  id: "c1", purpose: "p", lane: "human", mr: { title: "t", description: "", sourceBranch: "f" }, source: { type: "files", baseDir: "", changeDir: "", deleted: [] },
  expected: [], acceptable: [], traps: [], score: { min: 0, max: 100 }, ...o,
});
const ok = (o: Partial<Extract<Attempt, { status: "succeeded" }>> = {}): Attempt => ({
  caseId: "c1", attempt: 1, status: "succeeded", score: 80, routing: { eligible: false, pass: true }, findings: [], split: false, costUsd: 0.1, tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, durationMs: 10, ...o,
});

describe("evaluation: khớp finding với nhãn", () => {
  it("cần đúng file và từ khoá, không phân biệt hoa thường tiếng Việt", () => {
    assert.ok(matchesLabel(finding({ title: "Hai request ĐỒNG THỜI" }), label()));
    assert.ok(!matchesLabel(finding({ file: "b.ts" }), label()));
    assert.ok(!matchesLabel(finding({ title: "Đặt tên khó hiểu" }), label()));
  });

  it("không có từ khoá thì phải trùng rule ở sát dòng đã gán", () => {
    const f = { title: "Sai", ruleId: "COR-04" };
    assert.ok(matchesLabel(finding({ ...f, line: 14 }), label()));
    assert.ok(!matchesLabel(finding({ ...f, line: 30 }), label()));
    assert.ok(!matchesLabel(finding({ ...f, line: null }), label()));
    assert.ok(!matchesLabel(finding({ ...f, ruleId: "COR-01" }), label()));
  });

  it("finding cho cả MR (không có file) chỉ khớp qua từ khoá", () => {
    assert.ok(matchesLabel(finding({ file: null, line: null }), label()));
    assert.ok(!matchesLabel(finding({ file: null, line: null, title: "x", ruleId: "COR-04" }), label()));
  });

  it("ghép một-một nhiều nhất, không phụ thuộc thứ tự finding", () => {
    const labels = [label({ id: "any", keywords: ["lỗi"] }), label({ id: "narrow", keywords: ["lỗi A"] })];
    const a = finding({ title: "lỗi A" }), b = finding({ title: "lỗi B" });
    assert.deepEqual(assign(labels, [a, b]), [1, 0]);
    assert.deepEqual(assign(labels, [b, a]), [0, 1]);
    assert.equal(assign(labels, [a]).filter((x) => x !== null).length, 1, "một finding không được tính cho hai lỗi");
  });
});

describe("evaluation: chấm một lần chạy", () => {
  it("tách tìm ra, chỉ hỏi và bỏ sót; câu hỏi không tính là tìm ra", () => {
    const c = golden({ expected: [expected(), expected({ id: "leak", keywords: ["rò rỉ"] }), expected({ id: "auth", keywords: ["phân quyền"] })] });
    const j = judge(c, [finding({ severity: "minor" }), finding({ kind: "question", title: "Có rò rỉ không?" }), finding({ kind: "praise", title: "phân quyền tốt" })]);
    assert.deepEqual(j.defects.map((d) => [d.id, d.status, d.severityOk]), [["race", "found", false], ["leak", "asked", null], ["auth", "missed", null]]);
  });

  it("phân loại phần còn lại của AI và bỏ qua finding tĩnh", () => {
    const c = golden({ expected: [expected()], acceptable: [label({ id: "test", keywords: ["thiếu test"] })], traps: [label({ id: "inject", keywords: ["injection"] })] });
    const { ai } = judge(c, [
      finding(), finding({ title: "Lại race" }), finding({ title: "Thiếu test" }), finding({ title: "SQL injection" }), finding({ title: "Tên xấu" }),
      finding({ source: "static", title: "Còn TODO" }), finding({ kind: "question", title: "Có injection?" }),
    ]);
    assert.deepEqual([ai.correct, ai.duplicate, ai.acceptable, ai.traps.map((t) => t.id), ai.unlabelled.map((f) => f.title)], [1, 1, 1, ["inject"], ["Tên xấu"]]);
  });
});

const report = (attempts: Attempt[], c: GoldenCase): EvaluationReport => {
  const judged = attempts.map((a) => judgeAttempt(c, a));
  return { meta: { createdAt: "2026-01-01T00:00:00Z", provider: "p", model: "", framework: "asdlc@1", repeat: 1, datasetDigest: "d1", cases: 1 }, metrics: aggregate(judged), attempts: judged };
};

describe("evaluation: chỉ số và baseline", () => {
  const c = golden({ expected: [expected(), expected({ id: "layer", level: "design", keywords: ["tầng"] })], score: { min: 0, max: 85 } });
  const both = [finding(), finding({ title: "Sai tầng" })];

  it("gộp recall theo loại lỗi, precision, độ ổn định điểm và chi phí", () => {
    const m = report([ok({ findings: both }), ok({ attempt: 2, score: 90, findings: [finding(), finding({ title: "Tên xấu" })] })], c).metrics;
    assert.deepEqual([m.recall, m.codeRecall, m.designRecall, m.precision, m.scoreInRange, m.scoreSpread], [0.75, 1, 0.5, 0.75, 0.5, 10]);
    assert.ok(Math.abs(m.costUsd! - 0.2) < 1e-9);
  });

  it("không có gì để đo thì trả null, không phải 0 hay 100%", () => {
    const m = report([ok()], golden()).metrics;
    assert.deepEqual([m.recall, m.precision, m.severityAccuracy, m.scoreSpread], [null, null, null, null]);
  });

  it("lần chạy lỗi không kéo chỉ số nhưng làm kết quả không dùng làm mốc được", () => {
    const r = report([ok({ findings: both }), { caseId: "c1", attempt: 2, status: "failed", error: "timeout", costUsd: 0.5, durationMs: 1 }, { caseId: "c1", attempt: 3, status: "skipped", error: "hết tiền" }], c);
    assert.equal(r.metrics.recall, 1);
    assert.ok(Math.abs(r.metrics.costUsd! - 0.6) < 1e-9, "tiền của lần lỗi vẫn phải tính");
    assert.equal(incompleteReasons(r.metrics).length, 2);
    assert.equal(compare(r, toBaseline(report([ok({ findings: both })], c))).ok, false);
  });

  it("báo khi chỉ số kém đi, bỏ qua dao động nhỏ, từ chối so khi bộ case khác", () => {
    const good = report([ok({ findings: both })], c), base = toBaseline(good);
    assert.deepEqual(compare(good, base), { ok: true, problems: [] });
    const worse = compare(report([ok({ findings: [finding()] })], c), base);
    assert.equal(worse.ok, false);
    assert.ok(worse.problems.some((p) => /thiết kế/.test(p)));
    const near = { ...base, metrics: { ...base.metrics, precision: 1.04 } };
    assert.equal(compare(good, near).ok, true);
    assert.match(compare(good, { ...base, meta: { ...base.meta, datasetDigest: "khác" } }).problems[0]!, /Bộ case khác/);
  });

  it("MR không được tự merge mà lọt luồng thì cả lần đo không đạt, không có dung sai", () => {
    const leak = { routing: { eligible: true, pass: true } };
    assert.equal(report([ok(leak)], golden()).metrics.leaks, 1);
    assert.equal(report([ok({ routing: { eligible: true, pass: false } })], golden()).metrics.leaks, 0);
    const routine = report([ok(leak), ok({ attempt: 2 })], golden({ lane: "routine" })).metrics;
    assert.deepEqual([routine.leaks, routine.laneCoverage], [0, 0.5]);
    assert.equal(report([ok(leak)], golden({ lane: "routine", expected: [expected()] })).metrics.leaks, 1, "có lỗi major thì nhãn thường quy cũng không được merge");
    const r = report([ok(leak)], golden());
    assert.equal(compare(r, toBaseline(r)).ok, false);
    assert.match(renderReport(r), /LỌT/);
  });

  it("báo cáo nêu rõ lỗi bỏ sót và mục chưa gán nhãn", () => {
    const md = renderReport(report([ok({ findings: [finding({ title: "Tên | xấu" })] })], c));
    assert.match(md, /bỏ sót: Race/);
    assert.match(md, /chưa gán nhãn: Tên \\\| xấu \(a\.ts:10, major\)/);
  });
});

describe("evaluation: nạp case", () => {
  const root = mkdtempSync(path.join(tmpdir(), "mrd-cases-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  let n = 0;
  const write = (yaml: string, files: Record<string, string>) => {
    const dir = path.join(root, `set-${++n}`);
    for (const [f, text] of Object.entries({ ...files, "case.yaml": `purpose: p\nlane: human\nmr: { title: t, description: d }\n${yaml}` })) {
      const p = path.join(dir, "one", f);
      mkdirSync(path.dirname(p), { recursive: true });
      writeFileSync(p, text);
    }
    return createEvaluationModule({ goldenDir: dir });
  };
  const expect = (fields: string) => `expected:\n  - { id: x, title: x, level: code, minSeverity: major, keywords: [x], ${fields} }`;

  it("đổi anchor thành số dòng của nhánh MR", async () => {
    const { cases } = await write(expect('files: [a.ts], anchor: "two"'), { "base/a.ts": "two\n", "change/a.ts": "one\ntwo\n" }).load();
    assert.equal(cases[0]!.expected[0]!.line, 2);
  });

  it("từ chối nhãn hỏng", async () => {
    const files = { "base/a.ts": "x\nx\n", "change/b.ts": "b\n" };
    await assert.rejects(write(expect('files: [a.ts], anchor: "x"'), files).load(), /khớp 2 dòng/);
    await assert.rejects(write(expect("files: [nope.ts]"), files).load(), /không có ở nhánh MR: nope\.ts/);
    await assert.rejects(write(`${expect("files: [a.ts]")}\ndeleted: [a.ts]`, files).load(), /không có ở nhánh MR/);
    await assert.rejects(write(expect("files: [a.ts]").replace("keywords: [x]", 'keywords: ["("]'), files).load(), /Biểu thức không hợp lệ/);
    await assert.rejects(write("extra: 1", files).load(), /extra/);
    await assert.rejects(write("", { "base/a.ts": "x" }).load(), /MR rỗng/);
    await assert.rejects(write("", files).load(["nope"]), /Không có case "nope"/);
  });

  it("dựng repo git tất định, áp cả file thêm lẫn file xoá", async () => {
    const api = write("deleted: [old.ts]", { "base/old.ts": "1\n", "base/a.ts": "1\n", "change/a.ts": "2\n" });
    const { cases } = await api.load();
    const [one, two] = await Promise.all(["r1", "r2"].map((d) => api.materialize(cases[0]!, path.join(root, d))));
    assert.equal(one!.headSha, two!.headSha);
    const diff = execFileSync("git", ["diff", "--name-status", one!.baseSha, one!.headSha], { cwd: one!.cloneUrl, encoding: "utf8" });
    assert.equal(diff, "M\ta.ts\nD\told.ts\n");
  });

  it("case lấy từ git giữ nguyên toạ độ", async () => {
    const sha = "a".repeat(40);
    const api = write(`git: { cloneUrl: "https://git.example.com/x.git", headRef: refs/merge-requests/3/head, baseSha: ${sha}, headSha: ${sha} }\n${expect("files: [a.ts], line: 7")}`, {});
    const { cases } = await api.load();
    assert.equal(cases[0]!.expected[0]!.line, 7);
    assert.deepEqual(await api.materialize(cases[0]!, path.join(root, "unused")), { cloneUrl: "https://git.example.com/x.git", headRef: "refs/merge-requests/3/head", targetBranch: "main", baseSha: sha, headSha: sha });
  });
});
