import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createInbox } from "../inbox.js";

const at = new Date();
const mr = (iid: number, headSha: string) => ({ iid, headSha, title: "t", authorUsername: "u", webUrl: "w", sourceBranch: "a", targetBranch: "main", state: "merged", draft: false, updatedAt: at });

describe("inbox sync", () => {
  it("MR merge khi chưa review, hoặc có commit sau lần review cuối, được nêu ra; đã review đúng commit thì ghi là đã merge", async () => {
    const head: Record<string, string> = { m2: "old", m3: "h3" };
    const m = {
      repos: { list: async () => [{ id: "r", platform: "gitlab", fullPath: "g/p", enabled: true, autoReview: false }], markPolled: async () => {} },
      settings: { get: async () => true },
      scm: { isConfigured: () => true, listMrs: async (_: string, __: string, state: string) => (state === "merged" ? [mr(1, "h1"), mr(2, "h2"), mr(3, "h3")] : []) },
      reviews: {
        listMrs: async () => ({ items: [], total: 0 }),
        findMr: async (_: string, iid: number) => (iid === 1 ? null : { id: `m${iid}` }),
        listRuns: async (f: { mrId: string }) => ({ items: [{ headSha: head[f.mrId] }], total: 1 }),
        latestRunByHead: async (id: string) => (id === "m3" ? { id: "r3", status: "succeeded", commentUrl: "u", humanReviewedAt: null } : null),
      },
    } as unknown as Parameters<typeof createInbox>[0];
    const log = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Parameters<typeof createInbox>[2];
    const inbox = createInbox(m, (async () => ({ status: "skipped", reason: "" })) as Parameters<typeof createInbox>[1], log);
    await inbox.sync({ review: false });
    const { items } = await inbox.list(false);
    assert.deepEqual(items.map((i) => [i.iid, i.bucket, i.reason]).sort(), [[1, "merged", "Merge khi chưa review lần nào"], [2, "merged", "Merge với commit mới chưa review"], [3, "merged", "Đã merge"]]);
  });

  it("MR đã merge (app biết) chuyển sang đã merge ngay dù chưa poll lại", async () => {
    let state = "opened";
    const m = {
      repos: { list: async () => [{ id: "r", platform: "gitlab", fullPath: "g/p", enabled: true, autoReview: false }], markPolled: async () => {} },
      settings: { get: async () => true },
      scm: { isConfigured: () => true, listMrs: async (_: string, __: string, s: string) => (s === "merged" ? [] : [mr(1, "h1")]) },
      reviews: {
        listMrs: async () => ({ items: [], total: 0 }),
        findMr: async () => ({ id: "m1", state }),
        listRuns: async () => ({ items: [], total: 0 }),
        latestRunByHead: async () => ({ id: "run", status: "succeeded", verdict: "comment", commentUrl: null, humanReviewedAt: null }),
      },
    } as unknown as Parameters<typeof createInbox>[0];
    const log = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Parameters<typeof createInbox>[2];
    const inbox = createInbox(m, (async () => ({ status: "skipped", reason: "" })) as Parameters<typeof createInbox>[1], log);
    await inbox.sync({ review: false });
    assert.equal((await inbox.list(false)).items.length, 1);
    state = "merged";
    const [item] = (await inbox.list(false)).items;
    assert.deepEqual([item!.bucket, item!.reason, item!.steps], ["merged", "Đã merge, bạn chưa xem", { ai: true, human: false, comment: false, merged: true }]);
  });
  it("MR đã biến khỏi danh sách đang mở được cập nhật trạng thái (merge không cần comment)", async () => {
    const saved: { iid: number; state: string }[] = [];
    const m = {
      repos: { list: async () => [{ id: "r", platform: "gitlab", fullPath: "g/p", enabled: true, autoReview: false }], markPolled: async () => {} },
      scm: {
        isConfigured: () => true,
        listMrs: async (_: string, __: string, state: string) => (state === "merged" ? [] : [{ iid: 2 }]),
        getMergeRequest: async (_: string, __: string, iid: number) => ({ iid, state: "merged", platform: "gitlab", createdAt: at, mergedAt: at }),
      },
      reviews: {
        listMrs: async (f: { state: string }) => ({ items: f.state === "opened" ? [{ iid: 1, memberId: "u" }, { iid: 2, memberId: "u" }] : [], total: 2 }),
        upsertMr: async (s: { iid: number; state: string }) => { saved.push({ iid: s.iid, state: s.state }); },
      },
    } as unknown as Parameters<typeof createInbox>[0];
    const log = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Parameters<typeof createInbox>[2];
    await createInbox(m, (async () => ({ status: "skipped", reason: "" })) as Parameters<typeof createInbox>[1], log).sync({ review: false });
    assert.deepEqual(saved, [{ iid: 1, state: "merged" }]);
  });
});
