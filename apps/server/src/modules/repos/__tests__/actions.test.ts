import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { laneActions } from "../domain/actions.js";

describe("repos: cách xử lý theo luồng", () => {
  it("cài đặt cũ áp cho cả hai luồng, cài đặt mới thắng", () => {
    const old = (publishComments: boolean | null) => laneActions({ routineAction: null, humanAction: null, publishComments });
    assert.deepEqual([old(null), old(true), old(false)], [{ routineAction: null, humanAction: null }, { routineAction: "comment", humanAction: "comment" }, { routineAction: "draft", humanAction: "draft" }]);
    assert.equal(laneActions({ routineAction: null, humanAction: "draft", publishComments: true }).humanAction, "draft");
  });
});
