import type { SyncTableSpec } from "../../kernel/sync-table.js";

/** Bảng của module được đồng bộ giữa các máy (thứ tự: cha trước con). */
export const SETTINGS_SYNC: SyncTableSpec[] = [
  { table: "setting", label: "cài đặt", pk: ["key"], ask: true, title: ["key"], skip: ["workDir", "triggerMode", "pollIntervalMin", "autoReviewQuietMin"] },
];
