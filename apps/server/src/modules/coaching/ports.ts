export interface HistoryFinding { category: string; ruleId: string | null; severity: string; kind: string; title: string; file: string | null; feedback: string | null; why: string | null; suggestion: string | null; evidence: string | null }
export interface HistoryMr {
  iid: number;
  title: string;
  webUrl: string;
  repoName: string;
  state: string;
  /** Các lần review thành công, cũ → mới. */
  openedAt: Date;
  mergedAt: Date | null;
  runs: { id: string; headSha: string; createdAt: Date; score: number | null; findings: HistoryFinding[] }[];
}
export interface MemberInfo { id: string; name: string; team: string | null; role: string | null; avatarUrl: string | null; accounts: string[] }

export interface MemberSource { get(id: string): Promise<MemberInfo> }
/** MR đã review của cả team; module tự lọc theo người. */
export interface HistorySource { history(since: Date): Promise<(HistoryMr & { memberId: string | null })[]> }
/** Một lượt hỏi AI không dùng tool. */
export interface PlanWriter { write(system: string, user: string): Promise<{ text: string; model: string | null; costUsd: number | null }> }
