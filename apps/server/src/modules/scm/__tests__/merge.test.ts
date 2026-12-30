import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { GitHubClient } from "../infra/github.js";
import { GitLabClient } from "../infra/gitlab.js";
import type { MrInfo } from "../domain/types.js";

const real = globalThis.fetch;
const mr = { projectPath: "g/p", iid: 1, headSha: "abc" } as MrInfo;
const bodies: unknown[] = [];
const fake = (async (_: unknown, init?: RequestInit) => { bodies.push(JSON.parse(String(init?.body))); return new Response("{}", { headers: { "content-type": "application/json" } }); }) as typeof fetch;

describe("merge", () => {
  afterEach(() => { globalThis.fetch = real; bodies.length = 0; });
  it("GitLab: gửi squash đúng lựa chọn, không chọn thì để MR quyết định", async () => {
    globalThis.fetch = fake;
    const gl = new GitLabClient("https://gl.example.com", "t");
    for (const o of [{ squash: true }, { squash: false }, {}]) await gl.mergeMergeRequest(mr, o);
    assert.deepEqual(bodies, [{ sha: "abc", squash: true }, { sha: "abc", squash: false }, { sha: "abc" }]);
  });
  it("GitHub: squash là merge_method", async () => {
    globalThis.fetch = fake;
    await new GitHubClient("t").mergeMergeRequest(mr, { squash: true });
    assert.deepEqual(bodies, [{ sha: "abc", merge_method: "squash" }]);
  });
  it("GitLab: pipeline chưa xanh hoặc thiếu phê duyệt thì chưa cho tự merge", async () => {
    const answer = (extra: object) => (async (url: unknown) => new Response(JSON.stringify(String(url).includes("/commits") ? [] : /merge_requests\/1$/.test(String(url))
      ? { iid: 1, title: "t", author: { username: "a", name: "a" }, state: "opened", sha: "h", created_at: "2026-01-01", updated_at: "2026-01-01", ...extra } : { id: 1, path_with_namespace: "g/p" }), { headers: { "content-type": "application/json" } })) as typeof fetch;
    const gl = new GitLabClient("https://gl.example.com", "t");
    const blocker = async (extra: object) => (globalThis.fetch = answer(extra), (await gl.getMergeRequest("g/p", 1)).mergeBlocker);
    assert.equal(await blocker({ detailed_merge_status: "mergeable", head_pipeline: { status: "success" } }), null);
    assert.equal(await blocker({ detailed_merge_status: "mergeable", head_pipeline: { status: "running" } }), "pipeline đang chạy");
    assert.equal(await blocker({ detailed_merge_status: "not_approved" }), "chưa đủ phê duyệt");
    assert.notEqual(await blocker({}), null);
  });
});
