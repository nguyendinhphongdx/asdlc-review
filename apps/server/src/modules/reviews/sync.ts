import type { SyncTableSpec } from "../../kernel/sync-table.js";

/** Bảng của module được đồng bộ giữa các máy (thứ tự: cha trước con). */
export const REVIEWS_SYNC: SyncTableSpec[] = [
  { table: "mergeRequest", label: "MR", pk: ["id"], key: ["repositoryId", "iid"], time: "updatedAt", volatile: ["updatedAt"], title: ["title"] },
  { table: "reviewRun", label: "lượt review", pk: ["id"], time: "finishedAt", parents: { mergeRequestId: "mergeRequest" } },
  { table: "reviewFinding", label: "finding", pk: ["id"], parents: { runId: "reviewRun" } },
  { table: "reviewCategoryScore", label: "điểm hạng mục", pk: ["id"], parents: { runId: "reviewRun" } },
  { table: "runUsage", label: "lượt gọi AI", pk: ["id"] },
  { table: "mrFlag", label: "cờ quan trọng", pk: ["repositoryId", "iid"], volatile: ["createdAt"] },
  { table: "commentPost", label: "comment đã đăng", pk: ["id"], parents: { mergeRequestId: "mergeRequest" } },
];
