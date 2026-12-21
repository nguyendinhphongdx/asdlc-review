import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createWorkspaceModule } from "../api.js";

const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd, encoding: "utf8" }).trim();

test("prepare trả phần thay đổi kể từ sinceSha, chỉ file thuộc MR", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "ws-inc-"));
  const origin = path.join(root, "origin");
  mkdirSync(origin);
  git(origin, "init", "-q", "-b", "main");
  writeFileSync(path.join(origin, "base.txt"), "base\n");
  git(origin, "add", "."); git(origin, "commit", "-qm", "base");
  git(origin, "checkout", "-qb", "feat");
  writeFileSync(path.join(origin, "a.txt"), "1\n");
  git(origin, "add", "."); git(origin, "commit", "-qm", "c1");
  const c1 = git(origin, "rev-parse", "HEAD");
  writeFileSync(path.join(origin, "b.txt"), "2\n");
  git(origin, "add", "."); git(origin, "commit", "-qm", "c2");
  const c2 = git(origin, "rev-parse", "HEAD");
  git(origin, "update-ref", "refs/merge-requests/1/head", c2);

  const ws = createWorkspaceModule({ reposDir: path.join(root, "repos"), runsDir: path.join(root, "runs") });
  const base = { repoKey: "t/r", cloneUrl: origin, targetBranch: "main", headRef: "refs/merge-requests/1/head", headSha: c2 };
  const inc = await ws.prepare({ ...base, runId: "r1", sinceSha: c1 });
  assert.deepEqual(inc.incremental?.files, ["b.txt"]);
  assert.match(inc.incremental!.diff, /b\.txt/);
  assert.doesNotMatch(inc.incremental!.diff, /a\.txt/);
  assert.equal(inc.numstat.length, 2); // diff đầy đủ của MR vẫn còn
  await inc.dispose();

  const none = await ws.prepare({ ...base, runId: "r2", sinceSha: "0".repeat(40) });
  assert.equal(none.incremental, undefined); // commit không tồn tại → review đầy đủ
  await none.dispose();
  const same = await ws.prepare({ ...base, runId: "r3", sinceSha: c2 });
  assert.equal(same.incremental, undefined);
  await same.dispose();
});
