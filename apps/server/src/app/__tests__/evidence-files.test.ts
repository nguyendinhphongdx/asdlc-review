import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { Finding } from "@mrd/contracts";
import { createAnalysisModule } from "../../modules/analysis/index.js";
import { verifyEvidence } from "../workflows/evidence.js";

const f = (file: string | undefined, evidence: string): Finding => ({ source: "ai", category: "x", severity: "major", kind: "issue", title: file ?? "chung", file, lineStart: 1, why: "", evidence, confidence: 1 });

describe("verifyEvidence", () => {
  it("bỏ trích dẫn bịa và file không tồn tại; không đọc ra ngoài checkout", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "ev-"));
    const dir = path.join(root, "repo");
    mkdirSync(dir);
    writeFileSync(path.join(root, "outside.env"), "TOKEN=abcdefghij");
    writeFileSync(path.join(dir, "a.ts"), "const total = price * qty;\n");
    symlinkSync(path.join(root, "outside.env"), path.join(dir, "link.ts"));
    const api = createAnalysisModule();
    const r = await verifyEvidence(dir, [f("a.ts", "const total = price * qty;"), f("a.ts", "return nothingLikeThis();"), f("gone.ts", "x = 1234567;"), f("../outside.env", "TOKEN=abcdefghij"), f("link.ts", "TOKEN=abcdefghij"), f(undefined, "")], new Set(["link.ts"]), api.anchorEvidence);
    assert.deepEqual(r.findings.map((x) => [x.title, x.evidence]), [["a.ts", "const total = price * qty;"], ["link.ts", undefined], ["chung", ""]]);
    assert.equal(r.dropped.length, 3);
  });
});
