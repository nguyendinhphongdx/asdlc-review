export interface DateRange {
  from: Date;
  to: Date;
}

export interface LeaderboardRow {
  memberId: string | null;
  name: string;
  usernames: string[];
  mrCount: number;
  runCount: number;
  avgFirstScore: number | null;
  avgFinalScore: number | null;
  improvement: number | null;
  rankScore: number | null;
  blockers: number;
  securityIssues: number;
  secretLeaks: number;
  conventionViolations: number;
  avgFilesChanged: number;
  linesChanged: number;
  avgReviewRounds: number;
  avgLeadTimeHours: number | null;
  mergedCount: number;
}

export interface OverviewStats {
  from: string;
  to: string;
  totalRuns: number;
  totalMrs: number;
  avgScore: number | null;
  passRate: number | null;
  findingsBySeverity: Record<string, number>;
  findingsByCategory: Record<string, number>;
  secretLeaks: number;
  securityIssues: number;
  conventionViolations: number;
  avgReviewDurationSec: number | null;
  avgLeadTimeHours: number | null;
  totalCostUsd: number;
  trend: { week: string; runs: number; avgScore: number | null }[];
  topRules: { ruleId: string; title: string; count: number }[];
  gradeDistribution: Record<string, number>;
}

export interface RepoBreakdownRow {
  repoId: string;
  mrCount: number;
  avgScore: number | null;
  blockers: number;
}

export interface Report {
  range: { from: string; to: string };
  overview: OverviewStats;
  leaderboard: LeaderboardRow[];
  byRepo: RepoBreakdownRow[];
}

/** Số góp ý theo ba nhóm mức độ (blocker+critical, major, minor+nit). */
export interface SeverityGroups { high: number; mid: number; low: number }

/** Một mốc trên trục thời gian của trang Tổng quan (ngày, tuần hoặc tháng). */
export interface DashboardBucketDto {
  start: string;
  opened: number;
  merged: number;
  reviews: number;
  avgScore: number | null;
  findings: SeverityGroups;
}

export interface DashboardTotalsDto {
  mrs: number;
  avgScore: number | null;
  passRate: number | null;
  serious: number;
  leadTimeHours: number | null;
  costUsd: number;
}

export interface DashboardDto {
  granularity: "day" | "week" | "month";
  passScore: number;
  totals: DashboardTotalsDto;
  /** Cùng số liệu của kỳ liền trước, cùng độ dài. */
  previous: DashboardTotalsDto;
  buckets: DashboardBucketDto[];
  /** Chặng đường của MR trong kỳ: mỗi bước là tập con của bước trước. */
  funnel: { reviewed: number; passedFirst: number; passedFinal: number; merged: number };
  /** Một điểm cho mỗi MR: cỡ thay đổi và điểm lần đầu. */
  points: { runId: string; iid: number; title: string; author: string; lines: number; score: number; serious: number }[];
  sizeBands: { label: string; mrs: number; avgScore: number | null }[];
  /** Loại vấn đề theo từng mốc thời gian, `counts` thẳng hàng với `buckets`. */
  categories: { category: string; name: string; total: number; counts: number[] }[];
  authors: { memberId: string | null; name: string; mrs: number; avgScore: number | null; findings: SeverityGroups }[];
  repos: { repoId: string; mrs: number; avgScore: number | null; findings: SeverityGroups }[];
  /** Nhận xét rút ra từ số liệu, chỉ nêu khi đủ dữ liệu. */
  insights: { tone: "good" | "bad" | "info"; text: string }[];
}
