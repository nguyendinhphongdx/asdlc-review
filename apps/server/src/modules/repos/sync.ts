import type { SyncTableSpec } from "../../kernel/sync-table.js";

/** Bảng của module được đồng bộ giữa các máy (thứ tự: cha trước con). */
export const REPOS_SYNC: SyncTableSpec[] = [
  { table: "repository", label: "repository", pk: ["id"], key: ["platform", "fullPath"], volatile: ["lastPolledAt", "createdAt"], ask: true, title: ["fullPath"] },
];
