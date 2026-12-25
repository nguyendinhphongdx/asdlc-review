import type { CoachingTrend, MemberIssueDto, MemberMrDto, MemberPlanDto, MemberSummaryDto } from "@mrd/contracts";
import type { HistoryFinding, HistoryMr } from "../ports.js";

const RANK: Record<string, number> = { blocker: 4, critical: 3, major: 2, minor: 1, info: 0 };
const rank = (s: string) => RANK[s] ?? 0;
/** Chỉ tính vấn đề thật: bỏ câu hỏi/lời khen và finding mà người review đã không đồng ý. */
const counts = (f: HistoryFinding) => f.kind === "issue" && f.feedback !== "disagree";
export const issueKey = (f: HistoryFinding) => f.ruleId ?? f.category;

const reviewed = (mrs: HistoryMr[]) => mrs.filter((m) => m.runs.length).sort((a, b) => a.runs[0]!.createdAt.getTime() - b.runs[0]!.createdAt.getTime());
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
/** Chất lượng lúc nộp = lần review đầu tiên của MR. */
const submitted = (m: HistoryMr) => m.runs[0]!.findings.filter(counts);

/** So tần suất mắc lỗi giữa nửa trước và nửa gần đây; dưới 4 MR thì chưa kết luận. */
function trend(mrs: HistoryMr[], key: string): CoachingTrend {
  if (mrs.length < 4) return "unknown";
  const half = Math.floor(mrs.length / 2);
  const share = (xs: HistoryMr[]) => xs.filter((m) => submitted(m).some((f) => issueKey(f) === key)).length / xs.length;
  const before = share(mrs.slice(0, half));
  const after = share(mrs.slice(half));
  return after < before * 0.6 ? "better" : after > before * 1.4 ? "worse" : "same";
}

export function computeIssues(history: HistoryMr[]): MemberIssueDto[] {
  const mrs = reviewed(history);
  const groups = new Map<string, { latest: HistoryFinding; severity: string; hits: Map<HistoryMr, HistoryFinding> }>();
  for (const m of mrs) {
    for (const f of submitted(m)) {
      const g = groups.get(issueKey(f)) ?? { latest: f, severity: f.severity, hits: new Map() };
      g.latest = f;
      if (rank(f.severity) > rank(g.severity)) g.severity = f.severity;
      g.hits.set(m, f);
      groups.set(issueKey(f), g);
    }
  }
  return [...groups]
    .map(([key, g]) => ({
      key, title: g.latest.title, category: g.latest.category, severity: g.severity, mrCount: g.hits.size, trend: trend(mrs, key),
      examples: [...g.hits].slice(-3).reverse().map(([m, f]) => ({ iid: m.iid, title: m.title, runId: m.runs[0]!.id, file: f.file, finding: f.title, why: f.why, suggestion: f.suggestion, evidence: f.evidence })),
    }))
    .sort((a, b) => b.mrCount - a.mrCount || rank(b.severity) - rank(a.severity));
}

export function computeMrs(history: HistoryMr[]): MemberMrDto[] {
  return reviewed(history).reverse().map((m) => {
    const first = m.runs[0]!;
    const last = m.runs.at(-1)!;
    return {
      iid: m.iid, title: m.title, webUrl: m.webUrl, repoName: m.repoName, state: m.state, reviewedAt: first.createdAt.toISOString(), runId: last.id,
      firstScore: first.score, latestScore: last.score, rounds: m.runs.length, issues: submitted(m).length,
      openHeavy: last.findings.filter((f) => counts(f) && f.feedback !== "fixed" && rank(f.severity) >= RANK.major!).length,
    };
  });
}

export function scoreSummary(history: HistoryMr[]): { avgFirstScore: number | null; scoreChange: number | null } {
  const scores = reviewed(history).map((m) => m.runs[0]!.score).filter((s): s is number => s !== null);
  const half = Math.floor(scores.length / 2);
  const change = scores.length < 4 ? null : Math.round((avg(scores.slice(half))! - avg(scores.slice(0, half))!) * 10) / 10;
  return { avgFirstScore: avg(scores), scoreChange: change };
}

export function summarize(memberId: string, history: HistoryMr[]): MemberSummaryDto {
  const mrs = computeMrs(history);
  const top = computeIssues(history)[0];
  return {
    memberId, mrCount: mrs.length, avgFirstScore: scoreSummary(history).avgFirstScore,
    stuck: mrs.filter((m) => m.state === "opened" && m.openHeavy > 0).length,
    topIssue: top ? { title: top.title, mrCount: top.mrCount } : null,
    lastReviewedAt: mrs[0]?.reviewedAt ?? null,
  };
}

/** Kế hoạch đã lập có hiệu quả không: đếm trên các MR được review SAU ngày lập. */
export function followUp(history: HistoryMr[], since: Date, focus: MemberPlanDto["focus"]): MemberPlanDto["followUp"] {
  const later = reviewed(history).filter((m) => m.runs[0]!.createdAt > since);
  return {
    mrs: later.length,
    focus: focus.filter((f) => f.key).map((f) => ({ key: f.key!, title: f.title, seen: later.filter((m) => submitted(m).some((x) => issueKey(x) === f.key)).length })),
  };
}
