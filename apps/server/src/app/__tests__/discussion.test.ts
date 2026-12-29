import { answerPending, pendingThreads, safeReply, sameSpot } from "../workflows/thread-replies.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { authorRepliedSince, discussionForReview, toDiscussionDto, unansweredByAuthor } from "../discussion.js";

const at = (m: number) => new Date(Date.UTC(2026, 0, 1, 0, m));
const note = (id: string, author: string, body: string, m: number, threadId = id) => ({ id, threadId, author, authorName: author, body, createdAt: at(m), file: null, line: null, resolved: null });
const dto = toDiscussionDto({ commits: [], notes: [note("1", "lead", "<!-- app -->\n**Thiếu kiểm tra null**", 1), note("2", "An", "Chỗ này đã kiểm tra ở service", 5, "1"), note("3", "lead", "Ok để mình xem", 6), note("4", "an", "Đã push bản sửa", 9)] }, "an", ["<!-- app -->"]);

test("nhận ra comment của app và của tác giả, bỏ marker ẩn", () => {
  assert.deepEqual(dto.notes.map((n) => [n.fromApp, n.fromAuthor]), [[true, false], [false, true], [false, false], [false, true]]);
  assert.equal(dto.notes[0]!.body, "**Thiếu kiểm tra null**");
});

test("chỉ đếm phản hồi của tác giả chưa có người trả lời", () => {
  assert.equal(unansweredByAuthor(dto.notes, at(0).toISOString()), 1);
  assert.equal(unansweredByAuthor(dto.notes, at(10).toISOString()), 0);
});

test("AI nhận comment của người, kèm góp ý đang được trả lời", () => {
  const list = discussionForReview(dto.notes);
  assert.deepEqual(list.map((n) => [n.author, n.isAuthor, n.replyTo]), [["An", true, "**Thiếu kiểm tra null**"], ["lead", false, null], ["an", true, null]]);
});

test("tác giả phản hồi sau lần review trước thì phải xét lại góp ý cũ", () => {
  const list = discussionForReview(dto.notes);
  assert.equal(authorRepliedSince(list, at(6)), true);
  assert.equal(authorRepliedSince(list, at(10)), false);
});

test("chỉ luồng góp ý của app mà người nói sau cùng mới chờ trả lời", () => {
  const n = (threadId: string, fromApp: boolean, createdAt: string, o: object = {}) => ({ id: `${threadId}-${createdAt}`, threadId, author: "a", authorName: "a", body: "**Lỗi X**", createdAt, file: "a.ts", line: 10, resolved: false, fromApp, fromAuthor: !fromApp, ...o });
  const pending = pendingThreads([n("cho", true, "1"), n("cho", false, "2"), n("dadap", true, "1"), n("dadap", false, "2"), n("dadap", true, "3"), n("dong", true, "1", { resolved: true }), n("dong", false, "2"), n("nguoi", false, "1")]);
  assert.deepEqual(pending.map((t) => t.id), ["cho"]);
  assert.ok(sameSpot({ file: "a.ts", lineStart: 13, title: "khác" }, pending[0]!));
  assert.ok(!sameSpot({ file: "a.ts", lineStart: 40, title: "khác" }, pending[0]!));
});

test("câu trả lời của AI không chạy được lệnh nhanh GitLab hay gọi lại bot", () => {
  const out = safeReply("Đồng ý.\n/merge\n> /approve\n@asdlc review", "@asdlc", "<!-- m -->");
  assert.ok(!/^\/(merge|approve)/m.test(out));
  assert.ok(!out.includes("@asdlc"));
  assert.ok(out.endsWith("<!-- m -->"));
});

test("phản hồi được nhận thì bỏ finding; đã đạt ngưỡng thì không gọi AI trả lời", async () => {
  const note = (fromApp: boolean, createdAt: string) => ({ id: createdAt, threadId: "t", author: "a", authorName: "a", body: "**Lỗi X**", createdAt, file: "a.ts", line: 10, resolved: false, fromApp, fromAuthor: !fromApp });
  const pending = pendingThreads([note(true, "1"), note(false, "2")]);
  const findings = [{ source: "ai", file: "a.ts", lineStart: 10, title: "Lỗi X" }, { source: "ai", file: "b.ts", lineStart: 1, title: "Khác" }];
  let called = 0;
  const run = (score: number) => answerPending({
    m: { settings: { get: async () => 70 }, scoring: { score: () => ({ total: score }) }, reviewer: { answerThreads: async () => (called++, { replies: [{ id: "t", stance: "accept" as const, text: "ok" }], usage: {} }) } } as never,
    pending, findings: findings as never, rubric: {} as never, changedLines: 1, signal: undefined, emit: () => undefined,
    request: { provider: "x", workdir: ".", language: "vi", mr: { title: "t" } },
  });
  const below = await run(50);
  assert.equal(below.replies.length, 1);
  assert.deepEqual(below.findings.map((f) => f.title), ["Khác"]);
  const passed = await run(80);
  assert.equal(passed.replies.length, 0);
  assert.equal(passed.findings.length, 2);
  assert.equal(called, 1);
});
