import type { SyncDiffDto } from "@mrd/contracts";
import type { SyncTableSpec } from "../../../kernel/sync-table.js";
import { fail, type Bundle } from "../api.js";
import { seal } from "../domain/crypto.js";
import { describeDiff } from "../domain/describe.js";
import type { Snapshot } from "../domain/merge.js";

interface VersionDeps {
  tables: SyncTableSpec[];
  store: { dump(): Promise<Snapshot> };
  locked<T>(fn: () => Promise<T>): Promise<T>;
  /** Tải và giải mã dữ liệu một phiên bản trên repo. */
  load(id: string): Promise<{ app: string; tables: Snapshot }>;
}

/** Xem và xuất từng phiên bản trên repo; không đổi dữ liệu máy này hay repo. */
export function createVersionOps(d: VersionDeps) {
  return {
    /** Khác biệt giữa một phiên bản và dữ liệu đang có trên máy này. */
    diffVersion: (id: string) => d.locked(async (): Promise<SyncDiffDto> => ({ groups: describeDiff(d.tables, (await d.load(id)).tables, await d.store.dump()) })),
    /** Một phiên bản thành file sao lưu, mở lại được bằng `importFile`. */
    exportVersion: (id: string, key: string) => d.locked(async (): Promise<string> => {
      if (key.length < 8) throw fail("Mật khẩu cần ít nhất 8 ký tự", "invalid_input");
      return seal(await d.load(id) satisfies Bundle, key);
    }),
  };
}
