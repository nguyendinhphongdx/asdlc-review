import assert from "node:assert/strict";
import { test } from "node:test";
import { createReviewActions } from "../workflows/review-actions.js";

test("người dùng đăng comment thì được ghi vào nhật ký, kèm trích nội dung không còn markdown", async () => {
  const posts: unknown[] = [];
  const m = {
    reviews: { getRun: async () => ({ mr: { id: "m1" } }), getMr: async () => ({ id: "m1", repositoryId: "r1", iid: 7 }), setCommentUrl: async () => undefined, setHumanReviewed: async () => undefined, recordComment: async (c: unknown) => void posts.push(c) },
    repos: { get: async () => ({ platform: "gitlab", fullPath: "g/p" }) },
    scm: { getMergeRequest: async () => ({}), upsertSummaryNote: async () => "https://gitlab/note/1" },
    publisher: { summaryMarker: "<!-- m -->" },
  };
  const actions = createReviewActions(m as never, { info: () => undefined } as never);
  await actions.postComment("run1", "## Cần sửa **trước khi** merge");
  assert.deepEqual(posts, [{ mrId: "m1", runId: "run1", source: "manual", url: "https://gitlab/note/1", excerpt: " Cần sửa trước khi merge" }]);
});
