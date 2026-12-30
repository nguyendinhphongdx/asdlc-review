import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

const MAGIC = "ASDLC1";

/** Nén rồi mã hoá AES-256-GCM bằng khoá sinh từ mật khẩu; ra chuỗi base64 để cất trong git hoặc file. */
export function seal(value: unknown, password: string): string {
  const salt = randomBytes(16), iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", scryptSync(password, salt, 32), iv);
  const data = Buffer.concat([cipher.update(gzipSync(JSON.stringify(value))), cipher.final()]);
  return Buffer.concat([Buffer.from(MAGIC), salt, iv, cipher.getAuthTag(), data]).toString("base64");
}

/** Ném lỗi khi sai mật khẩu hoặc dữ liệu bị sửa. */
export function unseal<T>(text: string, password: string): T {
  const buf = Buffer.from(text, "base64");
  if (buf.subarray(0, 6).toString() !== MAGIC) throw new Error("Không phải dữ liệu đồng bộ của ASDLC Review");
  const salt = buf.subarray(6, 22), iv = buf.subarray(22, 34), tag = buf.subarray(34, 50);
  const d = createDecipheriv("aes-256-gcm", scryptSync(password, salt, 32), iv);
  d.setAuthTag(tag);
  return JSON.parse(gunzipSync(Buffer.concat([d.update(buf.subarray(50)), d.final()])).toString()) as T;
}
