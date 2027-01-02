import { goldenCli } from "../src/app/evaluation/cli.js";
import { dropSecrets } from "../src/kernel/config.js";
import { ModuleError } from "../src/kernel/errors.js";

const env = { ...process.env };
dropSecrets(process.env);
try {
  process.exitCode = await goldenCli(process.argv.slice(2), env);
} catch (err) {
  // Lỗi có mã là lỗi cấu hình/dữ liệu: nói gọn. Lỗi khác là bug, giữ nguyên stack.
  if (!(err instanceof ModuleError)) throw err;
  console.error(err.message);
  process.exitCode = 1;
}
