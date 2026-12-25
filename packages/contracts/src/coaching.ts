/** Hồ sơ phát triển của một thành viên, dựng từ các lần review. Số liệu do code tính; AI chỉ viết kế hoạch. */
export type CoachingTrend = "better" | "worse" | "same" | "unknown";

export interface MemberMrDto {
  iid: number;
  title: string;
  webUrl: string;
  repoName: string;
  state: string;
  reviewedAt: string;
  runId: string;
  firstScore: number | null;
  latestScore: number | null;
  rounds: number;
  /** Số vấn đề ở lần nộp đầu. */
  issues: number;
  /** Vấn đề nặng (major trở lên) còn lại ở lần review mới nhất. */
  openHeavy: number;
}

export interface MemberIssueDto {
  key: string;
  title: string;
  category: string;
  severity: string;
  /** Số MR mắc / tổng số MR đã review. */
  mrCount: number;
  trend: CoachingTrend;
  /** Lần gặp gần nhất trước. `title` là tiêu đề MR, `finding` là tên lỗi ở MR đó. */
  examples: { iid: number; title: string; runId: string; file: string | null; finding: string; why: string | null; suggestion: string | null; evidence: string | null }[];
}

export interface CoachingFocus {
  /** Mã vấn đề (khớp `MemberIssueDto.key`) để theo dõi ở các MR sau. */
  key: string | null;
  title: string;
  why: string;
  actions: string[];
  signal: string;
}

/** AI nhận xét một vấn đề: thói quen đằng sau các lần mắc và nên làm gì. */
export interface CoachingInsight { key: string; assessment: string; advice: string }

export interface MemberPlanDto {
  id: string;
  createdAt: string;
  summary: string;
  strengths: string[];
  focus: CoachingFocus[];
  insights: CoachingInsight[];
  /** Từ khi lập kế hoạch: trong `mrs` MR mới, mỗi trọng tâm còn gặp ở bao nhiêu MR. */
  followUp: { mrs: number; focus: { key: string; title: string; seen: number }[] };
  basedOnMrs: number;
  model: string | null;
  costUsd: number | null;
}

/** Một dòng trong danh sách thành viên. */
export interface MemberSummaryDto {
  memberId: string;
  mrCount: number;
  avgFirstScore: number | null;
  /** MR đang mở còn vấn đề nặng. */
  stuck: number;
  topIssue: { title: string; mrCount: number } | null;
  lastReviewedAt: string | null;
}

/** Số đo trên một tập MR đã review. `good`: lần nộp đầu đạt từ hạng B; `reReviewed`: phải review lại sau khi đổi code. */
export interface MemberStatsDto {
  mrs: number;
  scored: number;
  good: number;
  reReviewed: number;
  merged: number;
  medianHoursToMerge: number | null;
  avgScore: number | null;
}

export type MemberMonthDto = MemberStatsDto & { month: string };

export interface MemberProfileDto {
  member: { id: string; name: string; team: string | null; role: string | null; avatarUrl: string | null; accounts: string[] };
  days: number;
  mrCount: number;
  avgFirstScore: number | null;
  /** Điểm lần đầu: nửa gần đây trừ nửa trước đó; null khi chưa đủ dữ liệu. */
  scoreChange: number | null;
  stats: MemberStatsDto;
  /** Cùng số đo trên MR của mọi thành viên, làm mốc so sánh. */
  team: MemberStatsDto;
  months: MemberMonthDto[];
  issues: MemberIssueDto[];
  mrs: MemberMrDto[];
  plans: MemberPlanDto[];
}
