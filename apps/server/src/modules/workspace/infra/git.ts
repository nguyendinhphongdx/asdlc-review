import { existsSync } from "node:fs";
import { mkdir, rm, unlink } from "node:fs/promises";
import path from "node:path";
import { run } from "../../../kernel/exec.js";

export interface GitCtx {
  auth?: string;
  secrets: string[];
}

export function gitRunner(ctx: GitCtx) {
  return (args: string[], cwd?: string, allowFailure = false) =>
    run("git", ["-c", "safe.bareRepository=all", ...(ctx.auth ? ["-c", `http.extraHeader=${ctx.auth}`] : []), ...args], {
      cwd,
      redact: ctx.secrets,
      timeoutMs: 15 * 60_000,
      env: { GIT_TERMINAL_PROMPT: "0" },
      allowFailure,
    });
}

// Khoá theo repo: fetch vào cùng một bare repo không được chạy song song.
const locks = new Map<string, Promise<unknown>>();
export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  locks.set(key, next);
  try {
    return await next;
  } finally {
    if (locks.get(key) === next) locks.delete(key);
  }
}

export async function ensureBare(git: ReturnType<typeof gitRunner>, bareDir: string, cloneUrl: string, refspecs: string[]) {
  await withLock(bareDir, async () => {
    await mkdir(path.dirname(bareDir), { recursive: true });
    if (!existsSync(bareDir)) await git(["clone", "--bare", "--quiet", cloneUrl, bareDir]);
    await git(["fetch", "--quiet", "--force", "origin", ...refspecs], bareDir);
  });
}

export async function resolveBase(bareDir: string, baseSha: string | null | undefined, targetRef: string, headSha: string) {
  if (baseSha && (await run("git", ["-c", "safe.bareRepository=all", "cat-file", "-e", `${baseSha}^{commit}`], { cwd: bareDir, allowFailure: true })).code === 0) return baseSha;
  return (await run("git", ["-c", "safe.bareRepository=all", "merge-base", targetRef, headSha], { cwd: bareDir })).stdout.trim();
}

export async function addWorktree(bareDir: string, wtDir: string, sha: string) {
  if (existsSync(wtDir)) await rm(wtDir, { recursive: true, force: true });
  await run("git", ["-c", "safe.bareRepository=all", "worktree", "prune"], { cwd: bareDir, allowFailure: true });
  await run("git", ["-c", "safe.bareRepository=all", "worktree", "add", "--detach", "--force", wtDir, sha], { cwd: bareDir });
}

export async function removeWorktree(bareDir: string, wtDir: string) {
  await run("git", ["-c", "safe.bareRepository=all", "worktree", "remove", "--force", wtDir], { cwd: bareDir, allowFailure: true });
  await rm(wtDir, { recursive: true, force: true });
}

const UNSAFE_CONFIG = [".claude/settings.json", ".claude/settings.local.json", ".mcp.json", ".codex/config.toml"];

/**
 * Code trong MR là dữ liệu không tin cậy. Agent CLI sẽ chạy trong worktree, nên gỡ các file cấu hình
 * có thể thực thi lệnh hoặc kết nối ra ngoài (hooks, MCP). Harness dạng tài liệu được giữ nguyên.
 * File git đang theo dõi được đánh dấu `skip-worktree`: nếu không, `git status`/`git diff` trong checkout báo chúng
 * bị xoá và agent tưởng đó là thay đổi của MR. Index này riêng của worktree nên không ảnh hưởng bare repo.
 */
export async function sanitizeWorktree(dir: string) {
  for (const f of UNSAFE_CONFIG) await unlink(path.join(dir, f)).catch(() => undefined);
  const g = ["-c", "safe.bareRepository=all"];
  const tracked = (await run("git", [...g, "ls-files", "-z", "--", ...UNSAFE_CONFIG], { cwd: dir })).stdout.split("\0").filter(Boolean);
  if (tracked.length) await run("git", [...g, "update-index", "--skip-worktree", "--", ...tracked], { cwd: dir });
}

export async function diffAgainstBase(wtDir: string, baseSha: string, headSha: string) {
  const range = `${baseSha}...${headSha}`;
  const [diff, numstat] = await Promise.all([
    run("git", ["-c", "safe.bareRepository=all", "diff", "--no-color", "--no-ext-diff", "-M", "--unified=3", range], { cwd: wtDir }),
    run("git", ["-c", "safe.bareRepository=all", "diff", "--numstat", "-M", range], { cwd: wtDir }),
  ]);
  return { diff: diff.stdout, numstat: numstat.stdout };
}

/** `since` có tồn tại trong bare repo và là tổ tiên của `head` không (sau force-push thì không). */
export async function isAncestor(bareDir: string, since: string, head: string): Promise<boolean> {
  const g = ["-c", "safe.bareRepository=all"];
  const has = await run("git", [...g, "cat-file", "-e", `${since}^{commit}`], { cwd: bareDir, allowFailure: true });
  if (has.code !== 0) return false;
  return (await run("git", [...g, "merge-base", "--is-ancestor", since, head], { cwd: bareDir, allowFailure: true })).code === 0;
}

/** Diff giữa hai commit, giới hạn trong `files` (đường dẫn tương đối). */
export async function diffSince(wtDir: string, since: string, head: string, files: string[]) {
  if (!files.length) return "";
  const r = await run("git", ["-c", "safe.bareRepository=all", "diff", "--no-color", "--no-ext-diff", "--unified=3", since, head, "--", ...files], { cwd: wtDir });
  return r.stdout;
}

/** Danh sách file đổi giữa hai commit. */
export async function filesSince(wtDir: string, since: string, head: string): Promise<string[]> {
  const r = await run("git", ["-c", "safe.bareRepository=all", "diff", "--name-only", "-M", since, head], { cwd: wtDir });
  return r.stdout.split("\n").map((x) => x.trim()).filter(Boolean);
}
