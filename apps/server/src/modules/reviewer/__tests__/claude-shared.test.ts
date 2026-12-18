import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { claudeCliProvider } from "../infra/claude-cli.js";

interface Call { args: string[]; input: string }

/** CLI giả: ghi lại args + stdin, lưu "transcript" như CLI thật và báo chi phí cộng dồn khi resume. */
function setup(opts: { sharedSession?: boolean; fork?: "ok" | "missing" | "api-error" } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "mrd-claude-"));
  const bin = path.join(dir, "claude.cjs");
  const log = path.join(dir, "calls.jsonl");
  const sessions = path.join(dir, "projects", "some-workdir");
  mkdirSync(sessions, { recursive: true });
  writeFileSync(path.join(sessions, "cua-nguoi-dung.jsonl"), "không được xoá");
  writeFileSync(bin, `#!${process.execPath}
const fs = require("fs");
const args = process.argv.slice(2);
const input = fs.readFileSync(0, "utf8");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, input }) + "\\n");
const at = (f) => args[args.indexOf(f) + 1];
const out = (o) => console.log(JSON.stringify({ type: "result", usage: { input_tokens: 1, output_tokens: 1 }, ...o }));
if (args.includes("--session-id")) fs.writeFileSync(${JSON.stringify(sessions)} + "/" + at("--session-id") + ".jsonl", input);
const fork = args.includes("--fork-session");
const mode = ${JSON.stringify(opts.fork ?? "ok")};
if (fork && mode === "missing") { console.error("No conversation found with session ID: x"); process.exit(1); }
if (fork && mode === "api-error") { out({ is_error: true, result: "overloaded" }); process.exit(1); }
out({ result: "{}", total_cost_usd: fork ? 0.07 : 0.05 });
`);
  chmodSync(bin, 0o755);
  const provider = claudeCliProvider({ bin, model: "m", maxBudgetUsd: 0, timeoutMs: 15_000, configDir: dir, sharedSession: opts.sharedSession ?? true });
  const calls = (): Call[] => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Call) : []);
  return { dir, provider, calls, files: () => readdirSync(sessions).sort() };
}

const open = { system: "SYS", context: "NGỮ CẢNH CHUNG", workdir: tmpdir() };
const at = (c: Call, flag: string) => c.args[c.args.indexOf(flag) + 1];

describe("claude-cli: phiên dùng chung (gốc + fork)", { skip: process.platform === "win32" }, () => {
  const dirs: string[] = [];
  const make = (o?: Parameters<typeof setup>[0]) => { const s = setup(o); dirs.push(s.dir); return s; };
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  it("tắt cờ thì provider không quảng cáo openShared", () => {
    assert.equal(make({ sharedSession: false }).provider.openShared, undefined);
  });

  it("gốc nhận ngữ cảnh; mỗi lượt fork từ gốc, cùng system + schema, chỉ gửi phần riêng", async () => {
    const s = make();
    const shared = (await s.provider.openShared!(open))!;
    await Promise.all([shared.run({ user: "khu vực A" }), shared.run({ user: "khu vực B" })]);
    const [base, ...forks] = s.calls();
    assert.equal(base!.input, "NGỮ CẢNH CHUNG");
    assert.ok(!base!.args.includes("--no-session-persistence"));
    assert.deepEqual(forks.map((f) => f.input).sort(), ["khu vực A", "khu vực B"]);
    for (const f of forks) {
      assert.equal(at(f, "--resume"), at(base!, "--session-id"));
      assert.ok(f.args.includes("--fork-session"));
      assert.equal(at(f, "--json-schema"), at(base!, "--json-schema"));
      assert.equal(at(f, "--append-system-prompt"), at(base!, "--append-system-prompt"));
    }
    assert.equal(new Set(s.calls().map((c) => at(c, "--session-id"))).size, 3);
    await shared.dispose();
  });

  it("chi phí của fork không tính lại phần của session gốc", async () => {
    const s = make();
    const shared = (await s.provider.openShared!(open))!;
    assert.equal(shared.opening.costUsd, 0.05);
    assert.ok(Math.abs((await shared.run({ user: "A" })).costUsd! - 0.02) < 1e-9);
    await shared.dispose();
  });

  it("dispose xoá mọi transcript đã tạo và không đụng session khác", async () => {
    const s = make();
    const shared = (await s.provider.openShared!(open))!;
    await shared.run({ user: "A" });
    assert.equal(s.files().length, 3);
    await shared.dispose();
    assert.deepEqual(s.files(), ["cua-nguoi-dung.jsonl"]);
  });

  it("CLI không tìm thấy session để fork thì lượt đó chạy độc lập với đủ ngữ cảnh", async () => {
    const s = make({ fork: "missing" });
    const shared = (await s.provider.openShared!(open))!;
    await shared.run({ user: "khu vực A" });
    const last = s.calls().at(-1)!;
    assert.ok(last.args.includes("--no-session-persistence") && !last.args.includes("--resume"));
    assert.equal(last.input, "NGỮ CẢNH CHUNG\n\nkhu vực A");
    await shared.dispose();
  });

  it("lỗi khác (API quá tải) không tự chạy lại để khỏi tốn gấp đôi", async () => {
    const s = make({ fork: "api-error" });
    const shared = (await s.provider.openShared!(open))!;
    await assert.rejects(shared.run({ user: "A" }), /overloaded/);
    assert.equal(s.calls().length, 2);
    await shared.dispose();
  });

  it("run thường vẫn không lưu session", async () => {
    const s = make();
    await s.provider.run({ system: "S", user: "U", workdir: tmpdir() });
    assert.ok(s.calls()[0]!.args.includes("--no-session-persistence"));
  });
});
