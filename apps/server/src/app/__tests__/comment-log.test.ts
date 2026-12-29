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

test("trả lời từ app đi đúng luồng, không có luồng thì thành comment mới", async () => {
  const sent: string[] = [];
  const m = {
    reviews: { findMr: async () => ({ id: "m1" }), recordComment: async () => undefined },
    repos: { get: async () => ({ id: "r1", platform: "gitlab", fullPath: "g/p" }) },
    scm: { getMergeRequest: async () => ({ webUrl: "u" }), reply: async (_: unknown, b: string) => void sent.push(`new:${b}`), replyThread: async (_: unknown, t: string, b: string) => void sent.push(`${t}:${b}`) },
  };
  const actions = createReviewActions(m as never, { info: () => undefined } as never);
  await actions.reply("r1", 7, "  đã rõ ", "abc");
  await actions.reply("r1", 7, "xin giải thích thêm");
  await assert.rejects(actions.reply("r1", 7, "   "));
  assert.deepEqual(sent, ["abc:đã rõ", "new:xin giải thích thêm"]);
});
