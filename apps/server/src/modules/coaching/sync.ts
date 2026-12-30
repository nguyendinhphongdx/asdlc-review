import type { SyncTableSpec } from "../../kernel/sync-table.js";

/** Bảng của module được đồng bộ giữa các máy (thứ tự: cha trước con). */
export const COACHING_SYNC: SyncTableSpec[] = [
  { table: "memberPlan", label: "kế hoạch cải thiện", pk: ["id"] },
];
