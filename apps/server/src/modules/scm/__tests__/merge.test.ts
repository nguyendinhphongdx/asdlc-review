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
});
