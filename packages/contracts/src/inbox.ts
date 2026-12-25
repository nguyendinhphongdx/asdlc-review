/**
 * MR đang ở đâu: chờ bạn, AI đang làm, bạn đã xem (chưa comment), đã comment (chờ tác giả/merge), đã merge,
 * hoặc chưa cần đụng tới.
 */
export type InboxBucket = "you" | "ai" | "seen" | "commented" | "merged" | "later";

/** Bốn mốc của một MR ở commit hiện tại. */
export interface MrSteps { ai: boolean; human: boolean; comment: boolean; merged: boolean }

/** Một MR đang mở do poller kéo về. */
export interface InboxItemDto {
  repoId: string;
  repoPath: string;
  iid: number;
  title: string;
  authorUsername: string;
  webUrl: string;
  sourceBranch: string;
  targetBranch: string;
  draft: boolean;
  /** Người dùng đánh dấu quan trọng. */
  flagged: boolean;
  /** Đang xung đột với nhánh đích (theo lần poll gần nhất). */
  conflicts: boolean;
  /** Số góp ý blocker/critical của lần review ở commit hiện tại. */
  severe: number;
  updatedAt: string;
  headSha: string;
  bucket: InboxBucket;
  steps: MrSteps;
  /** Vì sao MR nằm ở nhóm đó, viết cho người đọc. */
  reason: string;
  /** pending = chưa có lần review nào cho commit này; reviewed = đã review xong commit hiện tại. */
  status: "pending" | "queued" | "running" | "failed" | "reviewed";
  runId?: string;
  /** Giai đoạn hiện tại của run đang chờ/chạy (queue | clone | … | publish). */
  stage?: string;
  /** Lý do lỗi của lần review gần nhất ở commit này (status = failed). */
  error?: string;
}
export interface InboxDto {
  items: InboxItemDto[];
  /** Lần poll gần nhất (null nếu chưa poll từ lúc khởi động). */
  polledAt: string | null;
  /** Poller tự chạy và tự xếp hàng review cho repo bật tự động. */
  autoPolling: boolean;
  errors: { repo: string; message: string }[];
  /** GitLab đã có token chưa (chưa có thì poller không làm gì). */
  connected: boolean;
  /** Số repo đã thêm và đang bật / số repo poll thành công ở lần gần nhất. */
  repos: { enabled: number; polled: number };
  /** Tổng MR đang mở thấy được ở lần poll gần nhất (kể cả MR đã review). */
  openMrs: number;
}
