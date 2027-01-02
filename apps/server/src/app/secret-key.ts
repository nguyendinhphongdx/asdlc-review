import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

export interface ResolvedKey { key: string; source: "env" | "file" }

/** Khoá lấy từ biến môi trường nếu đủ dài, không thì dùng/tạo file (0600) trong thư mục dữ liệu. */
function resolveKey(envKey: string, minLength: number, file: string): ResolvedKey {
  if (envKey.length >= minLength) return { key: envKey, source: "env" };
  if (existsSync(file)) return { key: readFileSync(file, "utf8").trim(), source: "file" };
  mkdirSync(path.dirname(file), { recursive: true });
  const key = randomBytes(32).toString("hex");
  writeFileSync(file, key, { mode: 0o600 });
  chmodSync(file, 0o600);
  return { key, source: "file" };
}

/** Khoá mã hoá secret (desktop truyền khoá lấy từ keychain; server tự đặt). Luôn nằm ngoài file DB. */
export const resolveMasterKey = (envKey: string, dataDir: string) => resolveKey(envKey, 16, path.join(dataDir, "secret.key"));

/** Token truy cập API (desktop truyền token mới mỗi lần mở; server giữ một token để phiên không mất khi khởi động lại). */
export const resolveApiToken = (envToken: string, dataDir: string) => resolveKey(envToken, 32, path.join(dataDir, "api.token"));
