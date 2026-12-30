import type { SyncTableSpec } from "../../kernel/sync-table.js";

/** Bảng của module được đồng bộ giữa các máy (thứ tự: cha trước con). */
export const AGENT_SYNC: SyncTableSpec[] = [
  { table: "agentMessage", label: "tin nhắn chat", pk: ["id"] },
  { table: "agentLesson", label: "mục bộ nhớ", pk: ["id"], ask: true, title: ["text"] },
  { table: "agentNote", label: "ghi chú", pk: ["id"] },
  { table: "agentAction", label: "đề xuất của agent", pk: ["id"] },
];
