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
