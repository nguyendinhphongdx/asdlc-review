import type { SyncTableSpec } from "../../kernel/sync-table.js";

/** Bảng của module được đồng bộ giữa các máy (thứ tự: cha trước con). */
export const FRAMEWORK_SYNC: SyncTableSpec[] = [
  { table: "customFramework", label: "framework", pk: ["id"], time: "updatedAt", volatile: ["updatedAt"], ask: true, title: ["name"] },
  { table: "frameworkVersion", label: "phiên bản framework", pk: ["id"], key: ["frameworkId", "version"], parents: { frameworkId: "customFramework" }, ask: true, title: ["note"] },
];
