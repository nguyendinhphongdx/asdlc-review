import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createAutoMerge } from "../workflows/auto-merge.js";

const repo = { id: "r", platform: "gitlab", fullPath: "g/p", enabled: true, autoMerge: true, targetBranches: null };
const ok = { state: "opened", headSha: "h", draft: false, conflicts: false, pipeline: "passed" as string | undefined, mergeBlocker: null as string | null | undefined, iid: 1, targetBranch: "main", authorUsername: "a", webUrl: "u" };

async function sweep(over: { mr?: object; run?: object; notes?: object[]; flagged?: boolean; repo?: object } = {}) {
  let merged = 0;
  const m = {
    repos: { list: async () => [{ ...repo, ...over.repo }] },
    settings: { get: async () => 70 },
    publisher: { summaryMarker: "<s>", inlineMarker: "<i>" },
    reviews: {
      listMrFlags: async () => (over.flagged ? [{ repositoryId: "r", iid: 1 }] : []),
      listMrs: async () => ({ items: [{ id: "x", iid: 1, memberId: null }] }),
      latestSucceeded: async () => ({ id: "run", headSha: "h", score: 90, findings: [], omittedFiles: [], createdAt: new Date("2026-01-02"), ...over.run }),
      latestRunByHead: async () => ({ status: "succeeded" }),
      upsertMr: async () => undefined, recordComment: async () => undefined,
    },
    scm: {
      isConfigured: () => true,
      getMergeRequest: async () => ({ ...ok, ...over.mr, createdAt: new Date(), mergedAt: null, closedAt: null }),
      listDiscussion: async () => ({ notes: over.notes ?? [], commits: [] }),
      mergeMergeRequest: async () => void merged++,
    },
  };
  const auto = createAutoMerge(m as never, { info: () => undefined, warn: () => undefined } as never);
  await auto.sweep();
  return { merged, why: auto.waiting("r", 1) };
}
const note = (body: string, createdAt: string, resolved: boolean | null = null) => ({ id: "1", threadId: "1", author: "b", authorName: "b", body, createdAt: new Date(createdAt), file: null, line: null, resolved });

describe("tự merge", () => {
  it("đủ điều kiện thì merge; comment cũ đã giải quyết và comment của app không cản", async () => {
    assert.equal((await sweep({ notes: [note("ok", "2026-01-01", true), note("<s> kết quả", "2026-01-03", false)] })).merged, 1);
  });
  it("thiếu một điều kiện là không merge, có nêu lý do", async () => {
    for (const over of [{ flagged: true }, { mr: { headSha: "new" } }, { mr: { mergeBlocker: "pipeline đang chạy" } }, { mr: { mergeBlocker: undefined } }, { mr: { draft: true } },
      { mr: { pipeline: "none" } }, { mr: { pipeline: undefined } },
      { run: { findings: [{ kind: "issue", severity: "critical" }] } }, { run: { findings: [{ kind: "issue", severity: "major" }] } }, { run: { omittedFiles: ["a"] } }, { notes: [note("khoan merge", "2026-01-03")] }, { notes: [note("sai rồi", "2026-01-01", false)] }]) {
      const r = await sweep(over);
      assert.equal(r.merged, 0, JSON.stringify(over));
      assert.ok(r.why, JSON.stringify(over));
    }
    for (const over of [{ repo: { autoMerge: false } }, { run: { score: 50 } }]) assert.equal((await sweep(over)).merged, 0);
  });
});
