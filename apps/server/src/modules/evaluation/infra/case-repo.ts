import { existsSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { run } from "../../../kernel/exec.js";
import type { GitSource, GoldenCase } from "../domain/case.js";

/** Tác giả và thời điểm cố định: cùng nội dung thì cùng SHA ở mọi máy. */
const IDENTITY = {
  GIT_AUTHOR_NAME: "Dev", GIT_AUTHOR_EMAIL: "dev@example.com", GIT_AUTHOR_DATE: "2026-01-05T09:00:00Z",
  GIT_COMMITTER_NAME: "Dev", GIT_COMMITTER_EMAIL: "dev@example.com", GIT_COMMITTER_DATE: "2026-01-05T09:00:00Z",
};

/** Dựng repo git của case vào `dir`; case lấy từ git thì dùng thẳng remote. */
export async function materialize(c: GoldenCase, dir: string): Promise<GitSource> {
  if (c.source.type === "git") {
    const { type: _type, ...source } = c.source;
    return source;
  }
  const { baseDir, changeDir, deleted } = c.source;
  await mkdir(dir, { recursive: true });
  const git = async (...args: string[]) => (await run("git", ["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, env: IDENTITY, timeoutMs: 60_000 })).stdout.trim();
  const commit = async (message: string) => {
    await git("add", "--all", "--force");
    await git("commit", "--quiet", "-m", message);
    return git("rev-parse", "HEAD");
  };
  await git("init", "--quiet", "-b", "main");
  await cp(baseDir, dir, { recursive: true });
  const baseSha = await commit("Initial import");
  await git("checkout", "--quiet", "-b", c.mr.sourceBranch);
  if (existsSync(changeDir)) await cp(changeDir, dir, { recursive: true });
  for (const f of deleted) await rm(path.join(dir, f));
  const headSha = await commit(c.mr.title);
  return { cloneUrl: dir, headRef: `refs/heads/${c.mr.sourceBranch}`, targetBranch: "main", baseSha, headSha };
}
