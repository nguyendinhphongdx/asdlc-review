import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Rubric } from "@mrd/contracts";
import { withShellNotes } from "../domain/codex-shell.js";
import { buildDesignPrompt, buildUnderstandPrompt } from "../domain/design-prompt.js";
import { buildUserPrompt } from "../domain/prompt.js";
import { DESIGN_JSON_SCHEMA, parseDesignText } from "../domain/schema.js";
import type { ReviewRequest } from "../domain/types.js";

const range = { baseSha: "b".repeat(40), headSha: "a".repeat(40) };
const cmd = `git --no-pager diff ${range.baseSha}...${range.headSha} -- <file>`;
const common = { provider: "p", workdir: "/x", language: "vi", mr: { title: "T", description: "" }, range };
const synthesis = (leads: NonNullable<ReviewRequest["synthesis"]>["leads"] = []): ReviewRequest => ({
  provider: "p", workdir: "/x", range, rubric: { categories: [], severity: {}, language: "vi", name: "x", version: "1" } as unknown as Rubric,
  mr: { iid: 1, title: "T", description: "", author: "a", sourceBranch: "s", targetBranch: "m", webUrl: "" },
  harness: { files: [], tree: "", discovered: [] }, stats: { filesChanged: 1, additions: 1, deletions: 0 },
  diff: "digest", omittedFiles: [], staticFindings: [], synthesis: { areas: [], designMaps: [], leads },
});

describe("prompt chỉ cách xem đúng thay đổi của MR", () => {
  it("lượt tổng hợp, thiết kế và đọc thiết kế cũ đều có lệnh diff kèm hai SHA khi agent có shell", () => {
    for (const p of [buildUserPrompt(synthesis(), true, true), buildDesignPrompt({ ...common, areas: [], designMaps: [], digest: "" }, true).user, buildUnderstandPrompt({ ...common, area: { label: "a", files: [] }, diff: "" }, true).user]) {
      assert.ok(p.includes(cmd));
      assert.match(p, /Never conclude from it that a file or a change is missing/);
    }
  });
  it("agent không có shell thì không được bảo chạy git; provider không đọc repo thì không nói gì về checkout", () => {
    const claude = buildUserPrompt(synthesis(), true, false);
    assert.ok(!claude.includes("git --no-pager") && claude.includes("You cannot run git here"));
    assert.ok(!buildUserPrompt(synthesis(), false).includes("# Checkout"));
  });
  it("finding ngoài khu vực được đưa vào lượt tổng hợp dưới dạng chưa kiểm", () => {
    const p = buildUserPrompt(synthesis([{ title: "Lệch hợp đồng", why: "vì sao", file: "b.ts", line: 3, from: "web" }]), true, true);
    assert.match(p, /# Unverified leads[\s\S]*b\.ts:3 Lệch hợp đồng/);
    assert.ok(!buildUserPrompt(synthesis(), true, true).includes("# Unverified leads"));
  });
  it("chỉ nhắc đọc UTF-8 trên Windows", () => {
    assert.match(withShellNotes("S", "win32"), /^S[\s\S]*Get-Content -Encoding UTF8/);
    assert.equal(withShellNotes("S", "darwin"), "S");
  });
  it("schema thiết kế đòi file và dẫn chứng, vẫn đọc được phản hồi thiếu hai trường này", () => {
    assert.deepEqual([...DESIGN_JSON_SCHEMA.properties.concerns.items.required], ["area", "severity", "text", "file", "evidence"]);
    assert.equal(parseDesignText('{"verdict":"accept","concerns":[{"area":null,"severity":"major","text":"x"}]}').concerns[0]!.text, "x");
  });
});
