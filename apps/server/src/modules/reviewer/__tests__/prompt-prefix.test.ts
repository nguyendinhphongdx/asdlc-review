import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Rubric } from "@mrd/contracts";
import { buildSharedContext, buildTaskPrompt, buildUserPrompt } from "../domain/prompt.js";
import type { ReviewRequest } from "../domain/types.js";

const rubric = { categories: [], severity: {}, gates: [], grades: [], language: "vi", id: "x", name: "x", version: "1", sizeBaseline: 200 } as unknown as Rubric;
const base: ReviewRequest = {
  provider: "p", workdir: "/x", rubric,
  mr: { iid: 1, title: "T", description: "d", author: "a", sourceBranch: "s", targetBranch: "m", webUrl: "" },
  harness: { files: [{ path: "AGENTS.md", kind: "instructions", content: "LUẬT CHUNG CỦA REPO", truncated: false }], tree: "src (2)", discovered: ["AGENTS.md"] },
  stats: { filesChanged: 2, additions: 2, deletions: 0 },
  notebook: ["bài học"], notes: [{ author: "an", text: "ghi chú" }],
  diff: "", omittedFiles: [], staticFindings: [],
};
const area = (label: string): ReviewRequest => ({
  ...base, diff: `diff của ${label}`,
  focus: { label, files: [`${label}.ts`], others: [] },
  staticFindings: [{ category: "c", ruleId: null, severity: "minor", kind: "issue", title: `tĩnh ${label}`, file: `${label}.ts`, why: "", confidence: 1, source: "static" }],
});

describe("prompt: phần chung đứng trước phần riêng", () => {
  for (const agentic of [true, false]) {
    it(`các khu vực có cùng prefix gồm rubric + harness + bộ nhớ (agentic=${agentic})`, () => {
      const shared = buildSharedContext(area("auth"), agentic);
      assert.equal(shared, buildSharedContext(area("billing"), agentic));
      for (const s of ["# Rubric", "harness", "bài học", "ghi chú", "src (2)"]) assert.ok(shared.includes(s), s);
      for (const s of ["auth", "tĩnh", "diff của"]) assert.ok(!shared.includes(s), s);
      assert.ok(buildUserPrompt(area("auth"), agentic).startsWith(shared));
    });
  }
  it("phần riêng chứa khu vực, finding tĩnh và diff", () => {
    const task = buildTaskPrompt(area("auth"));
    for (const s of ["# Your area: auth", "tĩnh auth", "diff của auth"]) assert.ok(task.includes(s), s);
    assert.ok(!task.includes("LUẬT CHUNG CỦA REPO"));
  });
});
