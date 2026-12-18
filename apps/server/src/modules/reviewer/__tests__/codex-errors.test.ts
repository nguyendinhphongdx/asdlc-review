import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { explainCodexFailure, isModelRejected, normalizeCodexModel } from "../domain/codex-errors.js";

const noise = "2026-12-18T02:47:27.533650Z ERROR codex_core_skills::service: failed to install system skills\n".repeat(3) + "x".repeat(2000);

describe("explainCodexFailure", () => {
  it("đưa lỗi API lên đầu dù bị chôn trong nhiễu", () => {
    const err = `${noise}\nUserPromptSubmit Completed ERROR: {"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The 'gpt-x' model is not supported with this account."}}\n`;
    const msg = explainCodexFailure(1, err, "");
    assert.match(msg, /^exit 1\. API 400 invalid_request_error: The 'gpt-x' model is not supported/);
    assert.ok(msg.length < 600);
  });

  it("mã 3221225786 được giải thích là tiến trình bị ngắt", () => {
    assert.match(explainCodexFailure(3221225786, "", ""), /0xC000013A.*bị ngắt/);
  });

  it("không có lỗi API thì lấy các dòng ERROR, bỏ mốc thời gian", () => {
    const msg = explainCodexFailure(3221225786, `${noise}`, "");
    assert.match(msg, /ERROR codex_core_skills::service: failed to install system skills/);
    assert.ok(!msg.includes("2026-12-18T"));
  });

  it("bỏ mã màu ANSI và chịu được đầu ra rỗng", () => {
    assert.ok(!explainCodexFailure(2, "\u001b[31mERROR\u001b[0m boom", "").includes("\u001b"));
    assert.match(explainCodexFailure(2, "", ""), /không có đầu ra/);
  });

  it("ưu tiên dòng Error: hơn dòng WARNING (mẫu thật khi không ghi được ~/.codex)", () => {
    const msg = explainCodexFailure(1, "WARNING: proceeding, even though we could not create PATH aliases: Operation not permitted (os error 1)\nError: failed to initialize in-process app-server client: Operation not permitted (os error 1)\n", "");
    assert.match(msg, /^exit 1\. Error: failed to initialize/);
  });
});

describe("isModelRejected", () => {
  it("nhận ra lỗi model không hỗ trợ của Codex", () => {
    assert.ok(isModelRejected(`ERROR: {"type":"error","status":400,"error":{"message":"The 'gpt-5.4' model is not supported when using Codex with a ChatGPT account.","code":"model_not_found"}}`));
    assert.ok(!isModelRejected("ERROR: rate limit exceeded"));
  });
});

describe("normalizeCodexModel", () => {
  it("quy tên hiển thị về mã model", () => {
    assert.equal(normalizeCodexModel("GPT-6.2-Sol"), "gpt-6.2-sol");
    assert.equal(normalizeCodexModel("  GPT-6.1 Terra "), "gpt-6.1-terra");
    assert.equal(normalizeCodexModel(""), "");
  });
});
