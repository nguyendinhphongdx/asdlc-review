import type { SyncResultDto } from "@mrd/contracts";
import { fail, newer, type Bundle, type Local } from "../api.js";
import { seal, unseal } from "../domain/crypto.js";
import type { Snapshot } from "../domain/merge.js";
import type { createBackups, BackupReason } from "../infra/backups.js";

interface FileDeps {
  appVersion: string;
  store: { dump(): Promise<Snapshot> };
  backups: ReturnType<typeof createBackups>;
  locked<T>(fn: () => Promise<T>): Promise<T>;
  local(): Promise<Local>;
  save(s: Local): Promise<void>;
  setBase(s: Local, id: string, tables: Snapshot): Promise<void>;
  replace(tables: Snapshot, mine: Snapshot, key: string, reason: BackupReason): Promise<void>;
  password(): string;
  hasPassword(): boolean;
  forgetBase(): void;
}

/** Sao lưu ra file, khôi phục từ file hoặc từ bản tự sao lưu. Chỉ đổi máy này, không đẩy gì lên repo. */
export function createFileOps(d: FileDeps) {
  return {
    /** Lấy lại một bản sao lưu (chỉ đổi máy này). Gốc chung cũng quay về lúc đó, nên đẩy lên sẽ phải trộn chứ không đè máy khác. */
    restoreBackup: (name: string, key?: string) => d.locked(async (): Promise<SyncResultDto> => {
      const text = await d.backups.read(name);
      if (!text) throw fail("Không tìm thấy bản sao lưu", "invalid_input");
      const secret = key || d.password();
      let bundle: Bundle;
      try { bundle = unseal<Bundle>(text, secret); } catch { throw fail("Không mở được bản sao lưu: sai mật khẩu", "invalid_input"); }
      if (newer(bundle.app, d.appVersion)) throw fail(`Bản sao lưu tạo bởi app ${bundle.app}, mới hơn máy này`);
      await d.replace(bundle.tables, await d.store.dump(), secret, "backup");
      const s = { ...(await d.local()), autoSync: false };
      if (bundle.base && d.hasPassword()) await d.setBase(s, bundle.base.id, bundle.base.tables);
      else await d.save({ ...s, base: null });
      d.forgetBase();
      return { ok: true, message: "Đã lấy lại bản sao lưu trên máy này. Tự đồng bộ đã tắt để bạn xem lại trước khi đẩy" };
    }),
    async exportFile(key: string): Promise<string> {
      if (key.length < 8) throw fail("Mật khẩu cần ít nhất 8 ký tự", "invalid_input");
      return seal({ app: d.appVersion, tables: await d.store.dump() } satisfies Bundle, key);
    },
    importFile: (text: string, key: string) => d.locked(async (): Promise<SyncResultDto> => {
      let bundle: Bundle;
      try { bundle = unseal<Bundle>(text.trim(), key); } catch { throw fail("Không đọc được file: sai mật khẩu hoặc không phải file sao lưu", "invalid_input"); }
      if (newer(bundle.app, d.appVersion)) throw fail(`File tạo bởi app ${bundle.app}, mới hơn máy này`);
      await d.replace(bundle.tables, await d.store.dump(), key, "import");
      await d.save({ ...(await d.local()), autoSync: false });
      return { ok: true, message: "Đã khôi phục từ file, dữ liệu cũ được sao lưu. Tự đồng bộ đã tắt để bạn xem lại trước khi đẩy" };
    }),
  };
}
