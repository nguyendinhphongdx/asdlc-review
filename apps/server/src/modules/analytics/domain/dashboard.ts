import type { DashboardBucketDto, DashboardDto, DashboardTotalsDto, SeverityGroups } from "@mrd/contracts";
import type { MemberRef, MrFactRow, RunFact } from "../ports.js";

const DAY = 86_400_000;
const avg = (xs: number[]): number | null => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const scores = (runs: (RunFact | undefined)[]) => runs.map((r) => r?.score).filter((s): s is number => s != null);
const issues = (r: RunFact | undefined) => (r?.findings ?? []).filter((f) => f.kind === "issue");
const group = (sev: string): keyof SeverityGroups => (sev === "blocker" || sev === "critical" ? "high" : sev === "major" ? "mid" : "low");
/** Vấn đề đếm trên lần review đầu của mỗi MR (chất lượng lúc nộp), như phần còn lại của analytics. */
const severity = (mrs: MrFactRow[]): SeverityGroups => {
  const out = { high: 0, mid: 0, low: 0 };
  for (const m of mrs) for (const f of issues(m.runs[0])) out[group(f.severity)]++;
  return out;
};

function totals(mrs: MrFactRow[], passScore: number): DashboardTotalsDto {
  const final = scores(mrs.map((m) => m.runs.at(-1)));
  const merged = mrs.filter((m) => m.mergedAt);
  return {
    mrs: mrs.length,
    avgScore: avg(final),
    passRate: final.length ? Math.round((final.filter((s) => s >= passScore).length / final.length) * 100) : null,
    serious: severity(mrs).high,
    leadTimeHours: avg(merged.map((m) => (m.mergedAt!.getTime() - m.openedAt.getTime()) / 3_600_000)),
    costUsd: Math.round(mrs.flatMap((m) => m.runs).reduce((a, r) => a + (r.costUsd ?? 0), 0) * 100) / 100,
  };
}

/** Đầu ngày/tuần/tháng theo giờ máy chạy server (desktop = giờ người dùng). */
function startOf(d: Date, g: DashboardDto["granularity"]): Date {
  if (g === "month") return new Date(d.getFullYear(), d.getMonth(), 1);
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (g === "week") x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
const next = (d: Date, g: DashboardDto["granularity"]) => (g === "month" ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : new Date(d.getFullYear(), d.getMonth(), d.getDate() + (g === "week" ? 7 : 1)));
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Tên đọc được của hạng mục trong các framework đi kèm; hạng mục tự thêm thì hiện theo id. */
const CATEGORY: Record<string, string> = {
  security: "Bảo mật", conventions: "Convention & đặt tên", testing: "Kiểm thử", performance: "Hiệu năng", maintainability: "Bảo trì & chất lượng code",
  documentation: "Tài liệu", architecture: "Kiến trúc & thiết kế", correctness: "Logic & tính đúng đắn", scope: "Mục tiêu & phạm vi", harness: "Quy trình & harness",
};
const BANDS: [string, number][] = [["≤ 50 dòng", 50], ["51–200", 200], ["201–500", 500], ["> 500", Infinity]];
/** Ít hơn chừng này MR thì chênh lệch chỉ là ngẫu nhiên, không rút nhận xét. */
const MIN_SAMPLE = 3;

function insights(d: Omit<DashboardDto, "insights">): DashboardDto["insights"] {
  const out: DashboardDto["insights"] = [];
  const { totals: now, previous: was } = d;
  if (now.avgScore != null && was.avgScore != null && now.mrs >= MIN_SAMPLE && was.mrs >= MIN_SAMPLE) {
    const diff = Math.round(now.avgScore - was.avgScore);
    if (Math.abs(diff) >= 3) out.push({ tone: diff > 0 ? "good" : "bad", text: `Điểm trung bình ${diff > 0 ? "tăng" : "giảm"} ${Math.abs(diff)} điểm so với kỳ trước (${Math.round(was.avgScore)} → ${Math.round(now.avgScore)}).` });
  }
  const small = d.points.filter((p) => p.lines <= 200), big = d.points.filter((p) => p.lines > 500);
  if (small.length >= MIN_SAMPLE && big.length >= MIN_SAMPLE) {
    const gap = Math.round(avg(small.map((p) => p.score))! - avg(big.map((p) => p.score))!);
    if (gap >= 5) out.push({ tone: "info", text: `MR trên 500 dòng thấp hơn ${gap} điểm so với MR dưới 200 dòng: chia nhỏ MR đang có lợi rõ.` });
  }
  const top = d.categories[0];
  const all = d.categories.reduce((a, c) => a + c.total, 0);
  if (top && all >= 5) out.push({ tone: "info", text: `Nhóm vấn đề nhiều nhất là “${top.name}”, chiếm ${Math.round((top.total / all) * 100)}% số góp ý.` });
  const { reviewed, passedFirst, passedFinal } = d.funnel;
  if (reviewed >= MIN_SAMPLE) out.push({ tone: passedFirst / reviewed >= 0.6 ? "good" : "bad", text: `${passedFirst}/${reviewed} MR đạt ngay lần review đầu${passedFinal > passedFirst ? `, sửa xong thêm ${passedFinal - passedFirst} MR đạt` : ""}.` });
  return out;
}

export function computeDashboard(mrs: MrFactRow[], previous: MrFactRow[], members: MemberRef[], range: { from: Date; to: Date }, passScore: number): DashboardDto {
  const days = (range.to.getTime() - range.from.getTime()) / DAY;
  const granularity = days <= 31 ? "day" : days <= 180 ? "week" : "month";
  const starts: Date[] = [];
  for (let t = startOf(range.from, granularity); t <= range.to; t = next(t, granularity)) starts.push(t);
  const index = new Map(starts.map((s, i) => [key(s), i]));
  const at = (d: Date) => index.get(key(startOf(d, granularity)));

  const buckets: DashboardBucketDto[] = starts.map((s) => ({ start: key(s), opened: 0, merged: 0, reviews: 0, avgScore: null, findings: { high: 0, mid: 0, low: 0 } }));
  const bucketScores: number[][] = starts.map(() => []);
  const cats = new Map<string, number[]>();
  for (const m of mrs) {
    const opened = at(m.openedAt), merged = m.mergedAt ? at(m.mergedAt) : undefined;
    if (opened !== undefined) buckets[opened]!.opened++;
    if (merged !== undefined) buckets[merged]!.merged++;
    m.runs.forEach((r, n) => {
      const i = at(r.createdAt);
      if (i === undefined) return;
      buckets[i]!.reviews++;
      if (r.score != null) bucketScores[i]!.push(r.score);
      if (n) return;
      for (const f of issues(r)) {
        buckets[i]!.findings[group(f.severity)]++;
        const row = cats.get(f.category) ?? starts.map(() => 0);
        row[i]!++;
        cats.set(f.category, row);
      }
    });
  }
  buckets.forEach((b, i) => { b.avgScore = avg(bucketScores[i]!); });

  const points = mrs.flatMap((m) => {
    const first = m.runs[0];
    if (!first || first.score == null) return [];
    return [{ runId: m.runs.at(-1)!.id, iid: m.iid, title: m.title, author: m.authorUsername, lines: first.additions + first.deletions, score: first.score, serious: issues(first).filter((f) => group(f.severity) === "high").length }];
  }).slice(-300);

  const byMember = new Map(members.map((m) => [m.id, m]));
  const authorGroups = new Map<string, MrFactRow[]>();
  const repoGroups = new Map<string, MrFactRow[]>();
  for (const m of mrs) {
    const a = m.memberId && byMember.has(m.memberId) ? `m:${m.memberId}` : `u:${m.authorUsername.toLowerCase()}`;
    authorGroups.set(a, [...(authorGroups.get(a) ?? []), m]);
    repoGroups.set(m.repositoryId, [...(repoGroups.get(m.repositoryId) ?? []), m]);
  }
  const passed = (r: RunFact | undefined) => r?.score != null && r.score >= passScore;
  const base: Omit<DashboardDto, "insights"> = {
    granularity,
    passScore,
    totals: totals(mrs, passScore),
    previous: totals(previous, passScore),
    buckets,
    funnel: {
      reviewed: mrs.length,
      passedFirst: mrs.filter((m) => passed(m.runs[0])).length,
      passedFinal: mrs.filter((m) => passed(m.runs[0]) || passed(m.runs.at(-1))).length,
      merged: mrs.filter((m) => (passed(m.runs[0]) || passed(m.runs.at(-1))) && m.mergedAt).length,
    },
    points,
    sizeBands: BANDS.map(([label, max], i) => {
      const inBand = points.filter((p) => p.lines <= max && p.lines > (BANDS[i - 1]?.[1] ?? -1));
      return { label, mrs: inBand.length, avgScore: avg(inBand.map((p) => p.score)) };
    }),
    categories: [...cats.entries()].map(([category, counts]) => ({ category, name: CATEGORY[category] ?? category, counts, total: counts.reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total).slice(0, 7),
    authors: [...authorGroups.entries()].map(([k, list]) => {
      const member = k.startsWith("m:") ? byMember.get(k.slice(2)) : undefined;
      return { memberId: member?.id ?? null, name: member?.name ?? list[0]!.authorUsername, mrs: list.length, avgScore: avg(scores(list.map((m) => m.runs.at(-1)))), findings: severity(list) };
    }).sort((a, b) => b.mrs - a.mrs || a.name.localeCompare(b.name)).slice(0, 12),
    repos: [...repoGroups.entries()].map(([repoId, list]) => ({ repoId, mrs: list.length, avgScore: avg(scores(list.map((m) => m.runs.at(-1)))), findings: severity(list) })).sort((a, b) => b.mrs - a.mrs).slice(0, 8),
  };
  return { ...base, insights: insights(base) };
}
