import type { SyncTableSpec } from "../../kernel/sync-table.js";

/** Bảng của module được đồng bộ giữa các máy (thứ tự: cha trước con). */
export const HARNESS_SYNC: SyncTableSpec[] = [
  { table: "harnessRuleFile", label: "bộ luật đã rút", pk: ["id"], key: ["repoId", "path", "hash"], time: "seenAt", volatile: ["seenAt"] },
  { table: "harnessRuleOff", label: "luật đã tắt", pk: ["repoId", "ruleKey"] },
];
