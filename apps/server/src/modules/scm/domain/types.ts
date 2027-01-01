import type { Platform } from "@mrd/contracts";

export interface MrInfo {
  platform: Platform;
  projectPath: string;
  projectId: string;
  projectWebUrl: string;
  defaultBranch: string | null;
  cloneUrl: string;
  iid: number;
  title: string;
  description: string;
  webUrl: string;
  sourceBranch: string;
  targetBranch: string;
  authorUsername: string;
  authorName: string;
  state: "opened" | "merged" | "closed";
  draft: boolean;
  createdAt: Date;
  mergedAt: Date | null;
  closedAt: Date | null;
  headSha: string;
  baseSha: string | null;
  startSha: string | null;
  /** Ref chứa head của MR trong remote (dùng để fetch). */
  headRef: string;
  commits: number;
  /** MR đang đặt sẵn là gộp commit khi merge (GitLab; GitHub không có). */
  squash?: boolean;
  /** Nhánh nguồn đang xung đột với nhánh đích. */
  conflicts?: boolean;
  /** Lý do nền tảng chưa cho merge (CI, phê duyệt...); null = merge được; undefined = không rõ (coi như chưa). */
  mergeBlocker?: string | null;
  /** Pipeline của commit mới nhất; "none" = nền tảng không có pipeline nào; undefined = không rõ. */
  pipeline?: "passed" | "not_passed" | "none";
  /** Nhánh nguồn nằm ở repo khác (fork); undefined = không rõ. */
  fromFork?: boolean;
}

export interface MergeOptions { squash?: boolean }

export interface OpenMrRef {
  iid: number;
  headSha: string;
  updatedAt: Date;
  draft: boolean;
}

export interface InlineComment {
  file: string;
  line: number;
  body: string;
}

export interface ParsedMrUrl {
  platform: Platform;
  projectPath: string;
  iid: number;
}

export type ScmEventKind = "mr_opened" | "mr_updated" | "mr_merged" | "mr_closed" | "mr_commented" | "review_requested";

export interface ScmEvent {
  platform: Platform;
  projectPath: string;
  iid: number;
  kind: ScmEventKind;
  headSha?: string;
  draft?: boolean;
  actor?: string;
}

export interface GitAuth {
  header?: string;
  secrets: string[];
}

/** Hợp đồng mà mỗi nền tảng phải hiện thực. */
import type { MrFileDiffDto as FileDiff } from "@mrd/contracts";
export type { FileDiff };

export interface DiscussionNote { id: string; threadId: string; author: string; authorName: string; body: string; createdAt: Date; file: string | null; line: number | null; resolved: boolean | null }
export interface MrCommit { sha: string; title: string; author: string; createdAt: Date }
/** Trao đổi trên MR: comment của người và app (bỏ ghi chú hệ thống), kèm các commit. */
export interface Discussion { notes: DiscussionNote[]; commits: MrCommit[] }

export interface PlatformClient {
  listDiscussion(projectPath: string, iid: number): Promise<Discussion>;
  replyThread(mr: MrInfo, threadId: string, body: string): Promise<void>;
  isConfigured(): boolean;
  getMergeRequest(projectPath: string, iid: number): Promise<MrInfo>;
  listOpen(projectPath: string, updatedAfter?: Date): Promise<OpenMrRef[]>;
  upsertSummaryNote(mr: MrInfo, body: string, marker: string): Promise<string | undefined>;
  postInline(mr: MrInfo, c: InlineComment): Promise<boolean>;
  reply(mr: MrInfo, body: string): Promise<void>;
  mergeMergeRequest(mr: MrInfo, opts?: MergeOptions): Promise<void>;
  /** Đóng MR không merge (mở lại được trên nền tảng). */
  closeMergeRequest(mr: MrInfo): Promise<void>;
  gitAuth(): GitAuth;
  /** Ảnh đại diện của một tài khoản; null nếu không có. */
  userAvatar(username: string): Promise<string | null>;
  /** Diff từng file của MR (để UI hiển thị như trang Changes). */
  getDiffs(projectPath: string, iid: number): Promise<FileDiff[]>;
}

export type ProbeErrorCode = "not_configured" | "unreachable" | "unauthorized" | "missing_scope" | "expired" | "no_projects" | "unknown";
export interface ConnectionProbe {
  ok: boolean;
  error?: { code: ProbeErrorCode; message: string };
  user?: { username: string; name: string };
  scopes?: string[];
  expiresAt?: string | null;
  projectCount?: number;
}
export interface ProjectProbe {
  ok: boolean;
  fullPath?: string;
  webUrl?: string;
  defaultBranch?: string | null;
  canCreateWebhook?: boolean;
  error?: string;
}

export interface DiscoverProject { path: string; name: string; webUrl: string; lastActivityAt: Date | null }
export interface DiscoverMr { iid: number; title: string; authorUsername: string; webUrl: string; sourceBranch: string; targetBranch: string; state: "opened" | "merged" | "closed"; draft: boolean; updatedAt: Date; headSha: string; conflicts?: boolean }
