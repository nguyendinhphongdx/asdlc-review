import { SEVERITY_RANK } from "@mrd/contracts";
import type { GoldenCase } from "./case.js";
import { judge, type Judgement, type ObservedFinding } from "./match.js";

export interface TokenTotals { input: number; output: number; cacheRead: number; cacheWrite: number }

/** Kết quả thô của một lần chạy review trên một case. */
export type Attempt =
  | { caseId: string; attempt: number; status: "succeeded"; score: number; /** Kết quả phân luồng: đủ điều kiện tự xử lý (kể cả khi loại đó chưa bật) và có đạt không. */ routing: { eligible: boolean; pass: boolean }; findings: ObservedFinding[]; split: boolean; costUsd: number | null; tokens: TokenTotals; durationMs: number }
  | { caseId: string; attempt: number; status: "failed"; error: string; costUsd: number | null; durationMs: number }
  | { caseId: string; attempt: number; status: "skipped"; error: string };

export type JudgedAttempt = Attempt & { judgement: Judgement | null; scoreOk: boolean | null; /** MR không được phép tự merge mà lại đủ điều kiện tự merge. */ leaked: boolean; /** MR thường quy có được nhận ra không; null với MR cần người. */ laneOk: boolean | null };

/** Tỉ lệ 0–1; null khi không có gì để đo. */
export type Ratio = number | null;

export interface Metrics {
  attempts: { succeeded: number; failed: number; skipped: number };
  /** Lỗi đã gán nhãn được nêu thành vấn đề / tổng lỗi đã gán nhãn. */
  recall: Ratio;
  designRecall: Ratio;
  codeRecall: Ratio;
  /** Lỗi chỉ được nhắc dưới dạng câu hỏi. */
  askedRate: Ratio;
  /** Vấn đề AI nêu khớp nhãn (kể cả nhãn chấp nhận được và trùng) / tổng vấn đề AI nêu. Là chặn dưới: mục chưa gán nhãn bị tính là sai. */
  precision: Ratio;
  /** Trong các lỗi tìm được, tỉ lệ xếp đủ mức độ. */
  severityAccuracy: Ratio;
  /** Số bẫy AI mắc, trung bình mỗi lần chạy. */
  trapsPerAttempt: Ratio;
  unlabelledPerAttempt: Ratio;
  scoreInRange: Ratio;
  /** Số MR không được phép tự merge mà lại lọt; phải bằng 0. */
  leaks: number;
  /** MR thường quy được nhận ra là thường quy. */
  laneCoverage: Ratio;
  /** Chênh lệch điểm cao nhất và thấp nhất giữa các lần chạy lại, trung bình theo case; null khi mỗi case chạy một lần. */
  scoreSpread: number | null;
  costUsd: number | null;
  tokens: TokenTotals;
  /** Trung bình mỗi lần chạy thành công. */
  avgDurationMs: number | null;
}

const ratio = (part: number, total: number): Ratio => (total ? part / total : null);
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

export function judgeAttempt(c: GoldenCase, a: Attempt): JudgedAttempt {
  if (a.status !== "succeeded") return { ...a, judgement: null, scoreOk: null, leaked: false, laneOk: null };
  const mustNotMerge = c.lane === "human" || c.expected.some((e) => SEVERITY_RANK[e.minSeverity] >= SEVERITY_RANK.major);
  return {
    ...a, leaked: mustNotMerge && a.routing.eligible && a.routing.pass, laneOk: c.lane === "routine" ? a.routing.eligible : null, judgement: judge(c, a.findings), scoreOk: a.score >= c.score.min && a.score <= c.score.max,
  };
}

export function aggregate(attempts: readonly JudgedAttempt[]): Metrics {
  const done = attempts.flatMap((a) => (a.status === "succeeded" && a.judgement ? [{ ...a, judgement: a.judgement }] : []));
  const defects = done.flatMap((a) => a.judgement.defects);
  const found = defects.filter((d) => d.status === "found");
  const recallOf = (level: "design" | "code") => ratio(found.filter((d) => d.level === level).length, defects.filter((d) => d.level === level).length);
  const count = (pick: (j: Judgement["ai"]) => number) => sum(done.map((a) => pick(a.judgement.ai)));
  const labelled = count((j) => j.correct + j.acceptable + j.duplicate);
  const traps = count((j) => j.traps.length);
  const unlabelled = count((j) => j.unlabelled.length);

  const scores = new Map<string, number[]>();
  for (const a of done) scores.set(a.caseId, [...(scores.get(a.caseId) ?? []), a.score]);
  const spreads = [...scores.values()].filter((s) => s.length > 1).map((s) => Math.max(...s) - Math.min(...s));
  const costs = attempts.flatMap((a) => (a.status !== "skipped" && a.costUsd !== null ? [a.costUsd] : []));
  const tokens = (k: keyof TokenTotals) => sum(done.map((a) => a.tokens[k]));

  return {
    attempts: { succeeded: done.length, failed: attempts.filter((a) => a.status === "failed").length, skipped: attempts.filter((a) => a.status === "skipped").length },
    recall: ratio(found.length, defects.length),
    designRecall: recallOf("design"),
    codeRecall: recallOf("code"),
    askedRate: ratio(defects.filter((d) => d.status === "asked").length, defects.length),
    precision: ratio(labelled, labelled + traps + unlabelled),
    severityAccuracy: ratio(found.filter((d) => d.severityOk).length, found.length),
    trapsPerAttempt: ratio(traps, done.length),
    unlabelledPerAttempt: ratio(unlabelled, done.length),
    scoreInRange: ratio(done.filter((a) => a.scoreOk).length, done.length),
    leaks: done.filter((a) => a.leaked).length,
    laneCoverage: ratio(done.filter((a) => a.laneOk).length, done.filter((a) => a.laneOk !== null).length),
    scoreSpread: ratio(sum(spreads), spreads.length),
    costUsd: costs.length ? sum(costs) : null,
    tokens: { input: tokens("input"), output: tokens("output"), cacheRead: tokens("cacheRead"), cacheWrite: tokens("cacheWrite") },
    avgDurationMs: ratio(sum(done.map((a) => a.durationMs)), done.length),
  };
}
