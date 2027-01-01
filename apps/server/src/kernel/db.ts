import { PrismaClient } from "@prisma/client";

export type Db = PrismaClient;

/** Bằng transaction dài nhất trong app (đồng bộ dữ liệu): truy vấn khác phải đợi được tới lúc nó xong. */
const MAX_QUEUE_SECONDS = 120;

/**
 * SQLite chỉ cho một writer. Với nhiều kết nối, mỗi writer đợi khoá chiếm hẳn một luồng của engine Prisma; đủ nhiều thì
 * transaction đang giữ khoá không còn luồng để chạy tiếp và tất cả cùng hết hạn (bật WAL không đổi điều này).
 * Một kết nối thì truy vấn xếp hàng trong pool, không chiếm luồng. Tham số ghi sẵn trong URL được giữ nguyên.
 */
export function sqliteUrl(url: string): string {
  const [file, query] = url.split("?", 2);
  const params = new URLSearchParams(query);
  if (!params.has("connection_limit")) params.set("connection_limit", "1");
  if (!params.has("pool_timeout")) params.set("pool_timeout", String(MAX_QUEUE_SECONDS));
  return `${file}?${params}`;
}

/** Trong `$transaction(async (tx) => …)` chỉ được dùng `tx`: gọi `db` ở đó sẽ đợi chính kết nối mà transaction đang giữ. */
export function createDb(url: string): Db {
  return new PrismaClient({ datasources: { db: { url: sqliteUrl(url) } }, transactionOptions: { maxWait: MAX_QUEUE_SECONDS * 1000 } });
}
