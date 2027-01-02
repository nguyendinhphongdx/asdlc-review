import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { triage, type TriageInput } from "../inbox-triage.js";
import { isPassed, staysQuiet } from "../pass.js";

const base: TriageInput = { run: null, reviewedBefore: false, willAutoReview: false, skipped: null };
const run = (status: string, passed = false, commentUrl: string | null = null, humanReviewedAt: Date | null = null) => ({ ...base, run: { status, passed, commentUrl, humanReviewedAt, needsHuman: false } });
const where = (i: TriageInput) => triage(i).bucket;

describe("triage MR", () => {
  it("AI xong → chờ bạn; bạn xác nhận → đã xem; có comment → đã comment", () => {
    assert.equal(where(run("succeeded")), "you");
    assert.equal(where(run("succeeded", false, null, new Date())), "seen");
    assert.equal(where(run("succeeded", false, "u", new Date())), "commented");
    assert.match(triage(run("succeeded", true, "u")).reason, /chờ merge/);
  });
  it("MR cần người: app tự comment rồi vẫn chờ bạn, cho tới khi bạn xác nhận đã xem", () => {
    const human = (seen: Date | null) => ({ ...base, run: { status: "succeeded", passed: true, commentUrl: "u", humanReviewedAt: seen, needsHuman: true } });
    assert.deepEqual([where(human(null)), where(human(new Date()))], ["you", "commented"]);
  });
  it("chưa xem, lỗi, bị dừng → cần bạn", () => {
    for (const i of [run("succeeded", true), run("failed"), run("cancelled")]) assert.equal(where(i), "you");
  });
  it("commit mới sau review: AI lo nếu bật tự động, không thì bạn", () => {
    assert.equal(where({ ...base, reviewedBefore: true, willAutoReview: true }), "ai");
    assert.match(triage({ ...base, reviewedBefore: true }).reason, /commit mới/);
  });
  it("draft bị bỏ qua không tính là việc; đã review tay thì theo kết quả", () => {
    assert.equal(where({ ...base, skipped: "Draft, repo đang bỏ qua", willAutoReview: true }), "later");
    assert.equal(where({ ...run("succeeded"), skipped: "Draft, repo đang bỏ qua" }), "you");
  });
});

describe("MR đạt", () => {
  it("cần đủ điểm và không có blocker", () => {
    assert.equal(isPassed(70, 0, 70), true);
    assert.equal(isPassed(69, 0, 70), false);
    assert.equal(isPassed(95, 1, 70), false);
    assert.equal(isPassed(null, 0, 0), false);
  });
  it("vẫn đạt thì lượt tự động im lặng; tụt điểm, chưa từng comment hoặc người bấm review thì đăng", () => {
    const i = { trigger: "poll", passed: true, previousPassed: true, previousCommentUrl: "u" };
    assert.equal(staysQuiet(i), true);
    for (const other of [{ passed: false }, { previousPassed: false }, { previousCommentUrl: null }, { trigger: "manual" }]) assert.equal(staysQuiet({ ...i, ...other }), false);
  });
});
