import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const KEEP = 10;
/** Vì sao có bản sao lưu: dữ liệu sắp bị thay bởi thao tác nào. */
export type BackupReason = "pull" | "merge" | "restore" | "discard" | "import" | "backup";
const NAME = /^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)_(pull|merge|restore|discard|import|backup)\.bin$/;

/** Bản sao lưu trên máy (đã mã hoá). Giữ riêng 10 bản mỗi loại, để lượt tự lấy không đẩy mất bản trước khi bỏ thay đổi. */
export function createBackups(dir: string) {
  const names = async () => (await readdir(dir).catch(() => [] as string[])).filter((n) => NAME.test(n)).sort();
  return {
    async add(reason: BackupReason, sealed: string) {
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}_${reason}.bin`), sealed, { mode: 0o600 });
      for (const old of (await names()).filter((n) => n.endsWith(`_${reason}.bin`)).slice(0, -KEEP)) await rm(path.join(dir, old), { force: true });
    },
    /** Mới nhất trước. */
    async list() {
      return (await names()).reverse().map((name) => {
        const [, stamp, reason] = NAME.exec(name)!;
        return { name, at: stamp!.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z/, "T$1:$2:$3.$4Z"), reason: reason as BackupReason };
      });
    },
    async read(name: string): Promise<string | null> {
      return NAME.test(name) ? readFile(path.join(dir, name), "utf8").catch(() => null) : null;
    },
  };
}
