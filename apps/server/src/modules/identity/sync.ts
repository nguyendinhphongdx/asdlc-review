import type { SyncTableSpec } from "../../kernel/sync-table.js";

/** Bảng của module được đồng bộ giữa các máy (thứ tự: cha trước con). */
export const IDENTITY_SYNC: SyncTableSpec[] = [
  { table: "member", label: "thành viên", pk: ["id"], volatile: ["avatarUrl", "createdAt"], ask: true, title: ["displayName"] },
  { table: "memberIdentity", label: "danh tính", pk: ["id"], key: ["platform", "username"], parents: { memberId: "member" }, sameParent: "memberId", title: ["username"] },
];
