import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createAnalysisModule } from "../../modules/analysis/index.js";
import { combineBehavior, routedFiles } from "../workflows/routing-facts.js";

describe("dữ kiện phân luồng", () => {
  it("đọc đổi tên, dòng thêm/xoá; dòng code bắt đầu bằng ++ hoặc -- không bị nhầm là tiêu đề", () => {
    const diff = ["diff --git a/old.ts b/new.ts", "similarity index 90%", "rename from old.ts", "rename to new.ts", "--- a/old.ts", "+++ b/new.ts", "@@ -1,2 +1,2 @@", "--- expect(a)", "+++ b/other.ts", " same", ""].join("\n");
    const num = (file: string, binary = false) => ({ file, additions: 1, deletions: 1, binary });
    const [a, b] = routedFiles([num("new.ts"), num("bin.dat", true)], createAnalysisModule().parseDiff(diff));
    assert.deepEqual([a!.path, a!.oldPath, a!.lines], ["new.ts", "old.ts", { added: ["++ b/other.ts"], removed: ["-- expect(a)"] }]);
    assert.equal(b!.lines, null);
  });

  it("review tăng dần: chỉ giữ nguyên khi cả phần cũ lẫn phần mới giữ nguyên", () => {
    assert.equal(combineBehavior("unchanged", "unchanged"), "unchanged");
    assert.equal(combineBehavior("unchanged", "changed"), "changed");
    assert.equal(combineBehavior("unchanged", null), "unsure");
    assert.equal(combineBehavior(null, "unchanged"), null);
  });
});
