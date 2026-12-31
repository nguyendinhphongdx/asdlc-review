import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createWorkspaceModule } from "../api.js";

const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd, encoding: "utf8" }).trim();

test("gỡ file cấu hình nguy hiểm mà checkout vẫn sạch, diff của MR vẫn đủ", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "ws-san-"));
  const origin = path.join(root, "origin");
  mkdirSync(path.join(origin, ".claude"), { recursive: true });
  git(origin, "init", "-q", "-b", "main");
  writeFileSync(path.join(origin, ".claude/settings.json"), "{}\n");
  writeFileSync(path.join(origin, ".mcp.json"), "{}\n");
  writeFileSync(path.join(origin, "a.txt"), "1\n");
  git(origin, "add", "."); git(origin, "commit", "-qm", "base");
  const base = git(origin, "rev-parse", "HEAD");
  git(origin, "checkout", "-qb", "feat");
  writeFileSync(path.join(origin, ".mcp.json"), '{"x":1}\n');
  writeFileSync(path.join(origin, "a.txt"), "2\n");
  git(origin, "commit", "-qam", "head");
  const head = git(origin, "rev-parse", "HEAD");
  git(origin, "update-ref", "refs/merge-requests/1/head", head);

  const ws = createWorkspaceModule({ reposDir: path.join(root, "repos"), runsDir: path.join(root, "runs") });
  const w = await ws.prepare({ repoKey: "t/r", runId: "r1", cloneUrl: origin, targetBranch: "main", headRef: "refs/merge-requests/1/head", headSha: head, baseSha: base });
  assert.ok(!existsSync(path.join(w.dir, ".mcp.json")) && !existsSync(path.join(w.dir, ".claude/settings.json")));
  assert.equal(git(w.dir, "status", "--porcelain"), "");
  assert.equal(git(w.dir, "diff", "--name-only"), "");
  // MR có sửa chính file bị gỡ thì thay đổi đó vẫn thấy được.
  assert.deepEqual(git(w.dir, "diff", "--name-only", `${base}...${head}`).split("\n"), [".mcp.json", "a.txt"]);
  assert.deepEqual(w.numstat.map((n) => n.file).sort(), [".mcp.json", "a.txt"]);
  await w.dispose();
  assert.ok(!existsSync(w.dir));
});
