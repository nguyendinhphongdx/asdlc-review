/** Ai phải làm bước tiếp theo với MR: bạn, AI, tác giả; hoặc đã đủ để merge; hoặc chưa cần đụng tới; `missed` = đã merge mà code chưa được review. */
export type InboxBucket = "you" | "ai" | "author" | "merge" | "later" | "missed";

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
  updatedAt: string;
  headSha: string;
  bucket: InboxBucket;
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
