import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDraft } from "../domain/draft.js";
import { parseGitLabWebhook } from "../domain/webhooks.js";

describe("draft/WIP", () => {
  it("nhận cờ draft và tiền tố WIP, không nhầm tiêu đề bình thường", () => {
    for (const t of ["WIP: a", "[WIP] a", "wip add b", "(draft) c", "Draft: d"]) assert.equal(isDraft(false, t), true, t);
    for (const t of ["Draft invoice export", "Wipe cache", "Fix WIP limit"]) assert.equal(isDraft(false, t), false, t);
    assert.equal(isDraft(true, "x"), true);
  });
  it("webhook GitLab: MR hết draft thì phát sự kiện dù không có commit mới; sửa mô tả thì không", () => {
    const update = (changes: object) => parseGitLabWebhook({}, { object_kind: "merge_request", project: { path_with_namespace: "g/p" }, object_attributes: { iid: 1, action: "update", title: "a" }, changes }, "");
    assert.equal(update({ draft: { previous: true, current: false } })?.kind, "mr_updated");
    assert.equal(update({ title: { previous: "WIP: a", current: "a" } })?.kind, "mr_updated");
    assert.equal(update({ description: { previous: "x", current: "y" } }), null);
  });
});
