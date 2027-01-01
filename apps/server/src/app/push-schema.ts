import { createRequire } from "node:module";
import path from "node:path";
import { ROOT_DIR } from "../kernel/config.js";
import { run } from "../kernel/exec.js";

export const SCHEMA_DIR = path.join(ROOT_DIR, "apps/server/prisma/schema");

/** Đưa cấu trúc bảng vào DB. Chạy prisma CLI bằng chính runtime hiện tại (không cần npx/PATH: app desktop đóng gói không có). */
export async function pushSchema(databaseUrl: string): Promise<void> {
  const prismaBin = createRequire(import.meta.url).resolve("prisma/build/index.js");
  await run(process.execPath, [prismaBin, "db", "push", "--skip-generate", "--schema", SCHEMA_DIR], {
    cwd: path.join(ROOT_DIR, "apps/server"),
    env: { DATABASE_URL: databaseUrl, ELECTRON_RUN_AS_NODE: process.versions.electron ? "1" : (process.env.ELECTRON_RUN_AS_NODE ?? "") },
    timeoutMs: 120_000,
  });
}
