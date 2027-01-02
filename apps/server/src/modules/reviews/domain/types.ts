import type { CommentPostDto } from "@mrd/contracts";
import type { AreaReportDto, MrKind, OverviewBlock, RunActivityEntry, FileReviewDto, HarnessLoadDto, HarnessReportDto, AiContextDto, MrDescriptionDto, OverviewSectionDto, RuleCheckDto } from "@mrd/contracts";
import type { RoutingDto, UsageTaskKind } from "@mrd/contracts";
import type { Grade, RunStatus, ReviewTrigger, Verdict } from "@mrd/contracts";

export interface CommentPostInput { mrId: string; runId?: string | null; source: "auto" | "manual" | "agent" | "merge" | "merged" | "close"; url?: string | null; inlineCount?: number; excerpt: string; error?: string | null }
/** Dòng nhật ký kèm thông tin MR; tên repo do tầng app ghép. */
export type CommentPostRecord = Omit<CommentPostDto, "repo">;

export interface MrSnapshot {
  repositoryId: string;
  iid: number;
  title: string;
  description: string;
  webUrl: string;
  sourceBranch: string;
  targetBranch: string;
  authorUsername: string;
  memberId?: string | null;
  state: "opened" | "merged" | "closed";
  draft: boolean;
  openedAt: Date;
  mergedAt?: Date | null;
  closedAt?: Date | null;
}

export interface MrDto extends Omit<MrSnapshot, "memberId" | "mergedAt" | "closedAt"> {
  id: string;
  memberId: string | null;
  mergedAt: Date | null;
  closedAt: Date | null;
  firstReviewAt: Date | null;
  firstScore: number | null;
  latestScore: number | null;
  reviewCount: number;
}

export interface StartRunInput {
  mrId: string;
  trigger: ReviewTrigger;
  triggeredBy?: string | null;
  headSha: string;
  baseSha?: string | null;
  provider?: string | null;
  frameworkId?: string | null;
  frameworkVersion?: string | null;
  commits?: number;
}

export interface FindingRecord {
  source: "ai" | "static";
  category: string;
  ruleId?: string | null;
  severity: string;
  kind: string;
  title: string;
  file?: string | null;
  lineStart?: number | null;
  lineEnd?: number | null;
  why: string;
  evidence?: string | null;
  suggestion?: string | null;
  question?: string | null;
  confidence: number;
  deduction: number;
}

export interface FindingDto extends FindingRecord {
  id: string;
  fingerprint: string;
  feedback: string | null;
}

export interface CategoryScoreRecord {
  category: string;
  name: string;
  weight: number;
  score: number;
  deduction: number;
  findings: number;
}

export interface RunResult {
  score: number;
  rawScore: number;
  grade: Grade;
  verdict: Verdict;
  gates: { id: string; reason: string; cap: number }[];
  summary: string;
  intent: string;
  strengths: string[];
  harnessFiles: string[];
  filesChanged: number;
  additions: number;
  deletions: number;
  durationMs: number;
  costUsd?: number | null;
  tokens?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } | null;
  model?: string | null;
  commentUrl?: string | null;
  commentDraft?: string | null;
  routing?: RoutingDto | null;
  areaReport?: AreaReportDto | null;
  stageTimings?: Record<string, number>;
  omittedFiles?: string[];
  frameworkId?: string | null;
  frameworkVersion?: string | null;
  harnessReport?: unknown;
  ruleChecks?: RuleCheckDto[];
  harnessLoad?: HarnessLoadDto | null;
  overview?: OverviewSectionDto[];
  blocks?: OverviewBlock[];
  mrKind?: MrKind | null;
  mrDescription?: MrDescriptionDto | null;
  aiContext?: AiContextDto | null;
  activity?: RunActivityEntry[];
  files?: FileReviewDto[];
  findings: FindingRecord[];
  categoryScores: CategoryScoreRecord[];
}

export interface RunSummary {
  id: string;
  /** Luồng xử lý và lý do; null với review chưa xong hoặc bản cũ. */
  routing: RoutingDto | null;
  mergeRequestId: string;
  round: number;
  status: RunStatus;
  stage: string | null;
  trigger: string;
  triggeredBy: string | null;
  headSha: string;
  provider: string | null;
  model: string | null;
  score: number | null;
  grade: string | null;
  verdict: string | null;
  /** Link comment tổng hợp đã đăng lên MR; null = kết quả mới chỉ nằm trong app. */
  commentUrl: string | null;
  /** Người review đã xác nhận xem kết quả; null = mới chỉ AI. */
  humanReviewedAt: Date | null;
  filesChanged: number;
  additions: number;
  deletions: number;
  durationMs: number | null;
  costUsd: number | null;
  error: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

export interface RunListItem extends RunSummary {
  mr: { id: string; iid: number; title: string; webUrl: string; authorUsername: string; memberId: string | null; repositoryId: string };
  findingCounts: Record<string, number>;
}

export interface RunDetail extends RunSummary {
  mr: MrDto;
  /** Người dùng đánh dấu lượt này bị xếp sai luồng. */
  routingWrong: boolean;
  frameworkId: string | null;
  frameworkVersion: string | null;
  baseSha: string | null;
  rawScore: number | null;
  gates: { id: string; reason: string; cap: number }[];
  summary: string | null;
  intent: string | null;
  strengths: string[];
  harnessFiles: string[];
  commits: number;
  commentDraft: string | null;
  areaReport: AreaReportDto | null;
  stageTimings: Record<string, number>;
  omittedFiles: string[];
  harnessReport: HarnessReportDto | null;
  harnessLoad: HarnessLoadDto | null;
  overview: OverviewSectionDto[];
  blocks: OverviewBlock[];
  mrKind: MrKind | null;
  mrDescription: MrDescriptionDto | null;
  aiContext: AiContextDto | null;
  activity: RunActivityEntry[];
  ruleChecks: RuleCheckDto[];
  files: FileReviewDto[];
  findings: FindingDto[];
  categoryScores: CategoryScoreRecord[];
}

export interface RunFilter {
  repositoryId?: string;
  memberId?: string;
  mrId?: string;
  status?: string;
  minScore?: number;
  maxScore?: number;
  from?: Date;
  to?: Date;
  limit?: number;
  offset?: number;
}

/** Dữ liệu thô cho phân tích: mỗi MR kèm các run thành công trong khoảng thời gian. */
export interface MrFact {
  mrId: string;
  repositoryId: string;
  iid: number;
  title: string;
  authorUsername: string;
  memberId: string | null;
  state: string;
  webUrl: string;
  openedAt: Date;
  mergedAt: Date | null;
  firstScore: number | null;
  runs: {
    id: string;
    round: number;
    headSha: string;
    createdAt: Date;
    score: number | null;
    grade: string | null;
    filesChanged: number;
    additions: number;
    deletions: number;
    durationMs: number | null;
    costUsd: number | null;
    findings: { category: string; ruleId: string | null; severity: string; kind: string; title: string; file: string | null; feedback: string | null; why: string | null; suggestion: string | null; evidence: string | null }[];
  }[];
}

/** Một lần gọi AI cần ghi lại. */
export interface UsageEntryInput {
  runId: string; mrId: string; kind: UsageTaskKind; label?: string;
  provider?: string | null; model?: string | null;
  tokens?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } | undefined;
  costUsd: number | null; durationMs?: number | null;
}
/** Một lần gọi AI kèm MR/repo/framework của run (cho thống kê usage). */
export interface UsageTaskRow {
  runId: string; mrId: string; repositoryId: string; frameworkId: string | null; kind: UsageTaskKind; createdAt: Date;
  provider: string | null; model: string | null; costUsd: number | null;
  inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number;
}

/** Một run (mọi trạng thái) cho thống kê usage. */
export interface UsageRunRow {
  runId: string; mrId: string; iid: number; title: string; repositoryId: string; createdAt: Date; status: string;
  provider: string | null; model: string | null; frameworkId: string | null; costUsd: number | null; durationMs: number | null; score: number | null;
  inputTokens: number | null; outputTokens: number | null; cacheReadTokens: number | null; cacheWriteTokens: number | null;
}

export interface RuleStat { ruleId: string; count: number; agree: number; disagree: number; fixed: number; severities: Record<string, number> }
export interface RuleStats { runs: number; rules: RuleStat[] }
