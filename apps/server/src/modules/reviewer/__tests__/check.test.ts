import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { createReviewerModule } from "../index.js";

/** Codex giả: -m gpt-bad → lỗi 400 như tài khoản ChatGPT thật; còn lại ghi {"reply":"OK"} vào file -o. */
function fakeCodex(): string {
  const f = path.join(mkdtempSync(path.join(tmpdir(), "fake-codex-")), "codex");
  writeFileSync(f, `#!${process.execPath}
const a = process.argv.slice(2);
if (a[0] === "--version") { console.log("codex 0"); process.exit(0); }
const out = a[a.indexOf("-o") + 1];
const m = a.includes("-m") ? a[a.indexOf("-m") + 1] : "";
if (m === "gpt-bad") { console.error('ERROR: {"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \\'gpt-bad\\' model is not supported when using Codex with a ChatGPT account.","code":"model_not_found"}}'); process.exit(1); }
require("node:fs").writeFileSync(out, JSON.stringify({ reply: "OK" }));
`);
  chmodSync(f, 0o755);
  return f;
}

const mk = () => createReviewerModule({ claude: { bin: "claude", model: "", maxBudgetUsd: 0 }, codex: { bin: fakeCodex(), model: "" }, gemini: { baseUrl: "", model: "" }, openai: { baseUrl: "", model: "" }, apiKeyFor: () => "", timeoutMs: 20_000 });

describe("reviewer.check", { skip: process.platform === "win32" }, () => {
  it("model chạy được → ok, kèm model đã dùng", async () => {
    const r = await mk().check({ provider: "codex-cli", model: "gpt-good" });
    assert.equal(r.ok, true);
    assert.equal(r.model, "gpt-good");
  });
  it("model bị từ chối → ok=false và nguyên nhân thật (không ném lỗi)", async () => {
    const r = await mk().check({ provider: "codex-cli", model: "gpt-bad" });
    assert.equal(r.ok, false);
    assert.match(r.error ?? "", /'gpt-bad' model is not supported when using Codex with a ChatGPT account/);
    assert.match(r.error ?? "", /Cài đặt → Model review/);
  });
  it("tên hiển thị viết hoa được quy về mã thường; kết quả kèm lệnh chạy tay", async () => {
    const r = await mk().check({ provider: "codex-cli", model: "GPT-6.2-Sol" });
    assert.equal(r.ok, true);
    assert.equal(r.model, "gpt-6.2-sol");
    assert.match(r.command ?? "", / exec --ephemeral -s read-only --skip-git-repo-check -m gpt-6\.2-sol "reply with the word OK"$/);
  });
  it("lỗi cũng kèm lệnh để tự chạy", async () => {
    const r = await mk().check({ provider: "codex-cli", model: "gpt-bad" });
    assert.match(r.command ?? "", /-m gpt-bad /);
  });
  it("provider lạ → ném invalid_input", async () => {
    await assert.rejects(() => mk().check({ provider: "nope" }), /không hỗ trợ/);
  });
});
