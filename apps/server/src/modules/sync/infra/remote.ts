import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { run } from "../../../kernel/exec.js";

export const DEFAULT_BRANCH = "asdlc-sync";
const CHUNK = 40 * 1024 * 1024;
export interface RemoteAuth { header?: string; secrets: string[] }
export class Rejected extends Error {}

export interface Version { id: string; parents: string[]; machine: { id: string; name: string }; at: string; app: string; summary: string[]; chunks: number }
export interface Manifest { format: 1; runner: { id: string; name: string } | null; versions: Version[] }
export interface Head { ref: string; commit: string | null; manifest: Manifest }

/** Repo git làm kho: nhánh `asdlc-sync` giữ manifest (đẩy kiểu fast-forward), mỗi bản dữ liệu ở một ref riêng để dọn được. */
export function createRemote(dir: string, auth: (url: string) => RemoteAuth) {
  const repo = path.join(dir, "repo.git");
  const env = { GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -o BatchMode=yes", GIT_AUTHOR_NAME: "asdlc", GIT_AUTHOR_EMAIL: "asdlc@localhost", GIT_COMMITTER_NAME: "asdlc", GIT_COMMITTER_EMAIL: "asdlc@localhost" };
  async function git(args: string[], opts: { url?: string; input?: string; allowFailure?: boolean } = {}) {
    if (!existsSync(repo)) { await mkdir(dir, { recursive: true }); await run("git", ["init", "--bare", "--quiet", repo], { env }); }
    const a = opts.url ? auth(opts.url) : { secrets: [] as string[] };
    const header = "header" in a && a.header ? ["-c", `http.extraHeader=${a.header}`] : [];
    return run("git", ["-c", "safe.bareRepository=all", ...header, ...args], { cwd: repo, env, redact: a.secrets, timeoutMs: 10 * 60_000, ...(opts.input != null ? { input: opts.input } : {}), ...(opts.allowFailure ? { allowFailure: true } : {}) });
  }
  const blob = async (content: string) => {
    const tmp = path.join(dir, `tmp-${process.pid}-${Math.random().toString(36).slice(2)}`);
    await writeFile(tmp, content);
    try { return (await git(["hash-object", "-w", tmp])).stdout.trim(); } finally { await rm(tmp, { force: true }); }
  };
  const commit = async (files: [string, string][], parent: string | null, message: string) => {
    const entries: string[] = [];
    for (const [name, content] of files) entries.push(`100644 blob ${await blob(content)}\t${name}`);
    const tree = (await git(["mktree"], { input: entries.join("\n") + "\n" })).stdout.trim();
    return (await git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message])).stdout.trim();
  };
  return {
    /** Repo đọc được mà không cần đăng nhập nghĩa là đang công khai. */
    async isPublic(url: string): Promise<boolean> {
      if (!/^https:\/\//.test(url)) return false;
      const r = await run("git", ["-c", "credential.helper=", "ls-remote", url], { env, allowFailure: true, timeoutMs: 30_000 });
      return r.code === 0;
    },
    async head(url: string, branch: string): Promise<Head> {
      const ref = `refs/heads/${branch}`;
      const ls = (await git(["ls-remote", url, ref], { url })).stdout.trim();
      if (!ls) return { ref, commit: null, manifest: { format: 1, runner: null, versions: [] } };
      await git(["fetch", "--quiet", "--force", url, ref], { url });
      const sha = ls.split(/\s+/)[0]!;
      const file = await git(["cat-file", "blob", `${sha}:manifest.json`], { allowFailure: true });
      if (file.code !== 0) throw new Error(`Nhánh ${branch} đang chứa nội dung khác, không phải dữ liệu đồng bộ. Hãy chọn tên nhánh khác`);
      return { ref, commit: sha, manifest: JSON.parse(file.stdout) as Manifest };
    },
    async data(url: string, v: Version): Promise<string> {
      await git(["fetch", "--quiet", "--force", url, `refs/asdlc/data/${v.id}`], { url });
      let out = "";
      for (let i = 0; i < v.chunks; i++) out += (await git(["cat-file", "blob", `FETCH_HEAD:data.${i}`])).stdout;
      return out.trim();
    },
    chunks: (sealed: string) => Math.max(1, Math.ceil(sealed.length / CHUNK)),
    /** Đẩy manifest mới kèm dữ liệu, xoá các bản đã quá hạn giữ; tất cả hoặc không. Bị máy khác đẩy trước thì ném `Rejected`. */
    async push(url: string, head: Head, manifest: Manifest, data: { id: string; sealed: string }[], drop: string[]): Promise<void> {
      const refs: string[] = [];
      for (const d of data) {
        const files: [string, string][] = [];
        for (let i = 0; i * CHUNK < d.sealed.length; i++) files.push([`data.${i}`, d.sealed.slice(i * CHUNK, (i + 1) * CHUNK)]);
        refs.push(`${await commit(files, null, `data ${d.id}`)}:refs/asdlc/data/${d.id}`);
      }
      const main = await commit([["manifest.json", JSON.stringify(manifest)]], head.commit, "sync");
      const r = await git(["push", "--quiet", "--atomic", url, `${main}:${head.ref}`, ...refs, ...drop.map((id) => `:refs/asdlc/data/${id}`)], { url, allowFailure: true });
      if (r.code === 0) return;
      if (/non-fast-forward|fetch first|rejected|stale info|failed to update ref/i.test(r.stderr)) throw new Rejected("Máy khác vừa đẩy trước");
      throw new Error(r.stderr.slice(0, 400));
    },
    async readFile(p: string): Promise<string | null> { return readFile(p, "utf8").catch(() => null); },
    async reset() { await rm(repo, { recursive: true, force: true }); },
  };
}
export type Remote = ReturnType<typeof createRemote>;
