import assert from "node:assert/strict";
import { test } from "node:test";
import { openedFiles } from "../workflows/harness-usage.js";

test("chỉ tính file AI thật sự mở, khớp đúng cả đường dẫn", () => {
  const paths = ["README.md", "docs/README.md", "docs/a.md", "docs/b.md", "docs/c.md"];
  const log = ["Đọc docs/README.md", "[api] Chạy: bash -lc 'sed -n 1,80p /w/docs/a.md'", "Tìm \"x\" trong docs/b.md", "AI: nên đọc docs/c.md"];
  assert.deepEqual([...openedFiles(log, paths, "/w")].sort(), ["docs/README.md", "docs/a.md"]);
});
