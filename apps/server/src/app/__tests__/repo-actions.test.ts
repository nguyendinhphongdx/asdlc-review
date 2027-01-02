import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { createDb } from "../../kernel/db.js";
import { createEventBus } from "../../kernel/event-bus.js";
import { silentLogger } from "../../kernel/logger.js";
import { createReposModule } from "../../modules/repos/index.js";
import { pushSchema } from "../push-schema.js";

describe("chuyển cài đặt comment cũ sang cách xử lý theo luồng", () => {
  it("đổi một luồng thì luồng kia giữ cách cũ, và chọn lại được theo framework", async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "mrd-repos-"));
    const url = `file:${path.join(tmp, "t.db")}`;
    await pushSchema(url);
    const db = createDb(url);
    try {
      const repos = createReposModule({ db, events: createEventBus(silentLogger) });
      const { id } = await repos.register({ platform: "gitlab", fullPath: "g/p", webUrl: "u" });
      await db.$executeRaw`UPDATE Repository SET publishComments = true WHERE id = ${id}`; // dữ liệu do phiên bản cũ ghi
      const pick = (r: { routineAction: string | null; humanAction: string | null }) => [r.routineAction, r.humanAction];
      assert.deepEqual(pick(await repos.update(id, { humanAction: null })), ["comment", null]);
      assert.deepEqual(pick(await repos.get(id)), ["comment", null]);
      assert.ok(!("publishComments" in (await repos.get(id))), "cột cũ không lộ ra ngoài module");
    } finally {
      await db.$disconnect();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
