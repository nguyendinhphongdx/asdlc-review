import assert from "node:assert/strict";
import { test } from "node:test";
import { commentWantsReview, latestHumanNote } from "../workflows/comment-trigger.js";
import { createRunControl } from "../workflows/run-control.js";
import { createStopOutdated, SUPERSEDED } from "../workflows/supersede.js";

test("có commit mới thì dừng lượt đang chạy/đang chờ ở commit cũ, giữ lượt của commit mới", async () => {
  const control = createRunControl();
  const running = control.register("chay");
  const cancelled: string[] = [];
  const m = { reviews: { listRuns: async () => ({ items: [{ id: "chay", status: "running", headSha: "a" }, { id: "cho", status: "queued", headSha: "a" }, { id: "moi", status: "queued", headSha: "b" }, { id: "xong", status: "succeeded", headSha: "a" }] }), cancelRun: async (id: string) => void cancelled.push(id) } };
  assert.equal(await createStopOutdated(m as never, control, undefined, { info: () => undefined } as never)("mr", "b"), 2);
  assert.equal(running.reason, SUPERSEDED);
  assert.deepEqual(cancelled, ["cho"]);
});

test("comment mới của người kích hoạt review lại, trừ khi đã đạt điểm hoặc đã chạy quá nhiều lượt", async () => {
  const at = new Date("2026-01-02T00:00:00Z");
  const m = (score: number, runs = 1) => ({ settings: { get: async () => 70 }, reviews: { listRuns: async () => ({ items: Array.from({ length: runs }, () => ({ headSha: "a", score, createdAt: at })) }) } }) as never;
  const latest = latestHumanNote([{ fromApp: false, createdAt: "2026-01-03T00:00:00.000Z" }, { fromApp: true, createdAt: "2026-01-09T00:00:00.000Z" }] as never);
  assert.equal(latest, "2026-01-03T00:00:00.000Z");
  assert.equal(await commentWantsReview(m(50), "mr", "a", latest), true);
  assert.equal(await commentWantsReview(m(80), "mr", "a", latest), false);
  assert.equal(await commentWantsReview(m(50, 4), "mr", "a", latest), false);
  assert.equal(await commentWantsReview(m(50), "mr", "a", "2026-01-01T00:00:00.000Z"), false);
  assert.equal(await commentWantsReview(m(50), "mr", "khac", latest), false);
});
