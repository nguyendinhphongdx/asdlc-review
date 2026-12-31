/** Đồng bộ dữ liệu giữa nhiều máy qua một repo git riêng tư. */
export type SyncState = "off" | "synced" | "ahead" | "behind" | "diverged" | "error";
export interface SyncVersionDto {
  id: string;
  parents: string[];
  machine: { id: string; name: string };
  at: string;
  /** Phiên bản app đã tạo bản này. */
  app: string;
  summary: string[];
  /** Còn giữ dữ liệu nên khôi phục được (bản cũ đã dọn thì chỉ còn trong lịch sử). */
  restorable: boolean;
}
export interface SyncStatusDto {
  state: SyncState;
  error: string | null;
  url: string | null;
  branch: string;
  autoSync: boolean;
  /** Chu kỳ tự đẩy của máy này (phút). */
  pushEveryMin: number;
  machine: { id: string; name: string };
  /** Bản đồng bộ gần nhất của máy này (gốc của các thay đổi chưa đẩy). */
  base: string | null;
  runner: { id: string; name: string; isMe: boolean } | null;
  /** Thay đổi trên máy này chưa đẩy. */
  pending: string[];
  /** Mới nhất trước. */
  versions: SyncVersionDto[];
}
export interface SyncConflictDto { id: string; label: string; title: string; kind: "edit" | "delete"; fields: { name: string; mine: unknown; theirs: unknown }[] }
export interface SyncResultDto { ok: boolean; message: string; conflicts?: SyncConflictDto[] }
/** Bản sao lưu trên máy, tạo trước mỗi lần dữ liệu bị thay. */
export interface SyncBackupDto { name: string; at: string; reason: "pull" | "merge" | "restore" | "discard" | "import" | "backup" }
/** Khác biệt giữa một phiên bản và dữ liệu đang có trên máy này. `items` cắt bớt khi quá dài, số đếm vẫn đủ. */
export interface SyncDiffDto {
  groups: { label: string; onlyMine: number; onlyVersion: number; changed: number; items: { title: string; kind: "onlyMine" | "onlyVersion" | "changed"; fields: { name: string; version: string; mine: string }[] }[] }[];
}
