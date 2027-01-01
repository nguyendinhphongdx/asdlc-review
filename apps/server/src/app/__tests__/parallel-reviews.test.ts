import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { loadConfig, ROOT_DIR } from "../../kernel/config.js";
import { silentLogger } from "../../kernel/logger.js";
import { createEvaluationModule } from "../../modules/evaluation/index.js";
import { buildContainer, type Container } from "../container.js";
import { createOfflineScm } from "../evaluation/offline-scm.js";
import { createStaticReviewer } from "../evaluation/static-reviewer.js";
import { pushSchema } from "../push-schema.js";

/** Nhiều hơn số luồng của engine Prisma (bằng số CPU): đủ để lộ việc writer chờ khoá chiếm hết luồng. */
const PARALLEL = Math.max(12, availableParallelism() * 2);

describe("nhiều review chạy song song trên một DB SQLite", () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "mrd-parallel-"));
  const { scm, register } = createOfflineScm();
  let c: Container;

  before(async () => {
    const config = loadConfig({ DATA_DIR: path.join(tmp, "data"), DATABASE_URL: `file:${path.join(tmp, "app.db")}`, REDIS_URL: "memory" });
    await pushSchema(config.databaseUrl);
    c = buildContainer(config, silentLogger, { scm, reviewer: createStaticReviewer() });
  });
  after(async () => {
    await c.stop();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("lượt nào cũng lưu được kết quả, tác giả mới chỉ được tạo một lần", async () => {
    const evaluation = createEvaluationModule({ goldenDir: path.join(ROOT_DIR, "evals/golden") });
    const [gc] = (await evaluation.load(["clean-rename"])).cases;
    const source = await evaluation.materialize(gc!, path.join(tmp, "origin"));
    const refs = Array.from({ length: PARALLEL }, (_, i) => register(`team/project-${i}`, gc!, source));

    const errors = (await Promise.allSettled(refs.map((ref) => c.workflows.reviewMergeRequest({ ...ref, trigger: "manual", force: true }))))
      .flatMap((r) => (r.status === "rejected" ? [String(r.reason)] : []));

    assert.deepEqual(errors, []);
    const { items } = await c.modules.reviews.listRuns({ limit: 100 });
    assert.deepEqual(items.map((r) => r.error ?? r.status), refs.map(() => "succeeded"));
    assert.equal((await c.modules.identity.list()).length, 1);
  });
});
