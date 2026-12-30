import assert from "node:assert/strict";
import { test } from "node:test";
import { inlinedHarness } from "../../modules/reviewer/index.js";
import { prepareRules, repoRuleChecks } from "../workflows/repo-rules.js";

const file = (path: string, content: string) => ({ path, kind: "instructions" as const, content, truncated: false, size: content.length, priority: 1 });

test("rút luật một lần cho mỗi phiên bản file, lọc theo phạm vi, và bỏ nguyên văn file đã có đủ luật", async () => {
  const saved: { path: string; hash: string; rules: unknown[] }[] = [];
  let calls = 0;
  const m = {
    harness: { rules: { cached: async () => [...saved], save: async (_: string, f: (typeof saved)[number]) => void saved.push(f), disabled: async () => new Set<string>() } },
    reviewer: { extractRules: async () => (calls++, { rules: [{ file: "AGENTS.md", text: "Module không được import nhau", level: "must", scope: [], line: 3 }, { file: "CONTRIBUTING.md", text: "Test đặt cạnh module web", level: "should", scope: ["web/**"], line: 1 }, { file: "CONTRIBUTING.md", text: "Không đọc process.env trong module", level: "must", scope: ["server/**"], line: 2 }], usage: {} }) },
  };
  const harness = { files: [file("AGENTS.md", "a"), file("CONTRIBUTING.md", "b")], load: [], discovered: [], tree: "", totalFiles: 2 };
  const run = () => prepareRules({ m: m as never, repoId: "r", harness: harness as never, changed: ["server/x.ts"], ai: { provider: "claude-cli", workdir: "." }, record: () => undefined, emit: () => undefined });
  const first = await run();
  const second = await run();
  assert.equal(calls, 1);
  assert.deepEqual(second.rules.map((r) => r.text), ["Module không được import nhau", "Không đọc process.env trong module"]);
  assert.deepEqual(inlinedHarness(first.files, true).map((f) => f.path), ["AGENTS.md"]);
  const checks = repoRuleChecks(second.rules, [{ ruleId: second.rules[1]!.id, status: "pass", note: "đã xem x.ts" }], [{ ruleId: second.rules[0]!.id, kind: "issue", title: "import chéo" }] as never);
  assert.deepEqual(checks.map((c) => c.status), ["fail", "pass"]);
});
