import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { triage, type TriageInput } from "../inbox-triage.js";

const base: TriageInput = { run: null, reviewedBefore: false, willAutoReview: false, skipped: null };
const run = (status: string, verdict: string | null = null, commentUrl: string | null = null) => ({ ...base, run: { status, verdict, commentUrl } });
const where = (i: TriageInput) => triage(i).bucket;

describe("triage MR", () => {
  it("đã comment thì rời khỏi việc của bạn: chờ tác giả, hoặc chờ merge nếu đạt", () => {
    assert.equal(where(run("succeeded", "request_changes", "u")), "author");
    assert.equal(where(run("succeeded", "comment", "u")), "author");
    assert.equal(where(run("succeeded", "approve", "u")), "merge");
  });
  it("chưa đăng comment, lỗi, bị dừng → cần bạn", () => {
    for (const i of [run("succeeded", "approve"), run("failed"), run("cancelled")]) assert.equal(where(i), "you");
  });
  it("commit mới sau review: AI lo nếu bật tự động, không thì bạn", () => {
    assert.equal(where({ ...base, reviewedBefore: true, willAutoReview: true }), "ai");
    assert.match(triage({ ...base, reviewedBefore: true }).reason, /commit mới/);
  });
  it("draft bị bỏ qua không tính là việc; đã review tay thì theo kết quả", () => {
    assert.equal(where({ ...base, skipped: "Draft, repo đang bỏ qua", willAutoReview: true }), "later");
    assert.equal(where({ ...run("succeeded", "comment"), skipped: "Draft, repo đang bỏ qua" }), "you");
  });
});
