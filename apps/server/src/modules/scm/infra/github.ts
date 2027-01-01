import { isDraft } from "../domain/draft.js";
import { ModuleError } from "../../../kernel/errors.js";
import { countDiff } from "../domain/diff.js";
import type { FileDiff, GitAuth, InlineComment, MrInfo, OpenMrRef, PlatformClient, MergeOptions } from "../domain/types.js";

interface GhPr { mergeable?: boolean | null; mergeable_state?: string;
  number: number; title: string; body: string | null; html_url: string; state: string; draft: boolean;
  created_at: string; updated_at: string; merged_at: string | null; closed_at: string | null; commits: number;
  user: { login: string }; head: { ref: string; sha: string; repo?: { id: number } | null };
  base: { ref: string; sha: string; repo: { id: number; full_name: string; html_url: string; clone_url: string; default_branch: string } };
}

export class GitHubClient implements PlatformClient {
  constructor(private token: string, private baseUrl = "https://api.github.com") {}
  isConfigured() { return Boolean(this.token); }

  private async api<T>(method: string, pathname: string, body?: unknown): Promise<T> {
    if (!this.token) throw new ModuleError("scm", "not_configured", "Chưa cấu hình GITHUB_TOKEN");
    const res = await fetch(`${this.baseUrl}${pathname}`, {
      method,
      headers: { Authorization: `Bearer ${this.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new ModuleError("scm", res.status === 404 ? "not_found" : res.status === 401 || res.status === 403 ? "unauthorized" : res.status === 422 ? "invalid_input" : "upstream_error", `GitHub ${method} ${pathname} → ${res.status}: ${text.slice(0, 400)}`);
    }
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  async userAvatar(username: string) {
    return (await this.api<{ avatar_url?: string | null }>("GET", `/users/${encodeURIComponent(username)}`)).avatar_url ?? null;
  }

  /** PR "clean" nghĩa là không kiểm tra nào đỏ, kể cả khi repo không có kiểm tra nào: phải đếm mới phân biệt được. */
  private async checksOf(projectPath: string, sha: string): Promise<MrInfo["pipeline"]> {
    try {
      const [runs, statuses] = await Promise.all([
        this.api<{ total_count: number }>("GET", `/repos/${projectPath}/commits/${sha}/check-runs?per_page=1`),
        this.api<{ total_count: number }>("GET", `/repos/${projectPath}/commits/${sha}/status?per_page=1`),
      ]);
      return runs.total_count + statuses.total_count > 0 ? "passed" : "none";
    } catch {
      return undefined; // token thiếu quyền đọc kiểm tra: không rõ, nơi dùng phải coi như chưa đạt
    }
  }

  async getMergeRequest(projectPath: string, iid: number): Promise<MrInfo> {
    const pr = await this.api<GhPr>("GET", `/repos/${projectPath}/pulls/${iid}`);
    const repo = pr.base.repo;
    const clean = pr.mergeable_state === "clean";
    return {
      platform: "github", projectPath: repo.full_name, projectId: String(repo.id), projectWebUrl: repo.html_url, defaultBranch: repo.default_branch,
      cloneUrl: repo.clone_url, iid: pr.number, title: pr.title, description: pr.body ?? "", webUrl: pr.html_url,
      sourceBranch: pr.head.ref, targetBranch: pr.base.ref, authorUsername: pr.user.login, authorName: pr.user.login,
      state: pr.merged_at ? "merged" : pr.state === "open" ? "opened" : "closed", draft: isDraft(pr.draft, pr.title),
      createdAt: new Date(pr.created_at), mergedAt: pr.merged_at ? new Date(pr.merged_at) : null, closedAt: pr.closed_at ? new Date(pr.closed_at) : null,
      headSha: pr.head.sha, baseSha: pr.base.sha, startSha: pr.base.sha, headRef: `refs/pull/${pr.number}/head`, commits: pr.commits, conflicts: pr.mergeable === false,
      // "clean" = merge được và mọi kiểm tra đã xanh; các trạng thái khác (unstable, blocked, behind...) đều chờ người.
      pipeline: clean ? await this.checksOf(projectPath, pr.head.sha) : "not_passed",
      fromFork: pr.head.repo?.id !== repo.id,
      mergeBlocker: clean ? null : `GitHub chưa cho merge (${pr.mergeable_state ?? "không rõ"})`,
    };
  }

  async getDiffs(projectPath: string, iid: number): Promise<FileDiff[]> {
    type F = { filename: string; previous_filename?: string; status: string; patch?: string };
    const all: F[] = [];
    for (let page = 1; page <= 10; page++) {
      const data = await this.api<F[]>("GET", `/repos/${projectPath}/pulls/${iid}/files?per_page=100&page=${page}`);
      all.push(...data);
      if (data.length < 100) break;
    }
    return all.map((f) => countDiff({ path: f.filename, oldPath: f.status === "renamed" ? (f.previous_filename ?? null) : null, status: f.status === "added" ? "added" : f.status === "removed" ? "deleted" : f.status === "renamed" ? "renamed" : "modified", diff: f.patch ?? "", truncated: !f.patch }));
  }

  async listOpen(projectPath: string, updatedAfter?: Date): Promise<OpenMrRef[]> {
    const prs = await this.api<GhPr[]>("GET", `/repos/${projectPath}/pulls?state=open&sort=updated&direction=desc&per_page=100`);
    return prs.filter((p) => !updatedAfter || new Date(p.updated_at) > updatedAfter).map((p) => ({ iid: p.number, headSha: p.head.sha, updatedAt: new Date(p.updated_at), draft: isDraft(p.draft, p.title) }));
  }

  async listDiscussion(projectPath: string, iid: number) {
    type C = { id: number; body: string | null; created_at: string; user: { login: string }; path?: string; line?: number | null; in_reply_to_id?: number };
    const [general, inline, commits] = await Promise.all([
      this.api<C[]>("GET", `/repos/${projectPath}/issues/${iid}/comments?per_page=100`),
      this.api<C[]>("GET", `/repos/${projectPath}/pulls/${iid}/comments?per_page=100`),
      this.api<{ sha: string; commit: { message: string; author: { name: string; date: string } } }[]>("GET", `/repos/${projectPath}/pulls/${iid}/commits?per_page=100`),
    ]);
    const note = (c: C, threadId: string) => ({ id: String(c.id), threadId, author: c.user.login, authorName: c.user.login, body: c.body ?? "", createdAt: new Date(c.created_at), file: c.path ?? null, line: c.line ?? null, resolved: null });
    return {
      notes: [...general.map((c) => note(c, `i${c.id}`)), ...inline.map((c) => note(c, `r${c.in_reply_to_id ?? c.id}`))].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
      commits: commits.map((c) => ({ sha: c.sha, title: c.commit.message.split("\n")[0]!, author: c.commit.author.name, createdAt: new Date(c.commit.author.date) })),
    };
  }

  async upsertSummaryNote(mr: MrInfo, body: string, marker: string) {
    const comments = await this.api<{ id: number; body: string }[]>("GET", `/repos/${mr.projectPath}/issues/${mr.iid}/comments?per_page=100`);
    const existing = comments.find((c) => c.body.includes(marker));
    const res = existing
      ? await this.api<{ html_url: string }>("PATCH", `/repos/${mr.projectPath}/issues/comments/${existing.id}`, { body })
      : await this.api<{ html_url: string }>("POST", `/repos/${mr.projectPath}/issues/${mr.iid}/comments`, { body });
    return res.html_url;
  }

  async postInline(mr: MrInfo, c: InlineComment) {
    try {
      await this.api("POST", `/repos/${mr.projectPath}/pulls/${mr.iid}/comments`, { body: c.body, commit_id: mr.headSha, path: c.file, line: c.line, side: "RIGHT" });
      return true;
    } catch (err) {
      if (err instanceof ModuleError && err.code === "invalid_input") return false;
      throw err;
    }
  }

  async reply(mr: MrInfo, body: string) {
    await this.api("POST", `/repos/${mr.projectPath}/issues/${mr.iid}/comments`, { body });
  }

  /** GitHub chỉ có luồng cho comment trên dòng code (`r<id>`); comment chung thì trả lời bằng comment mới. */
  async replyThread(mr: MrInfo, threadId: string, body: string) {
    if (!threadId.startsWith("r")) return this.reply(mr, body);
    await this.api("POST", `/repos/${mr.projectPath}/pulls/${mr.iid}/comments/${encodeURIComponent(threadId.slice(1))}/replies`, { body });
  }

  async mergeMergeRequest(mr: MrInfo, opts: MergeOptions = {}) {
    await this.api("PUT", `/repos/${mr.projectPath}/pulls/${mr.iid}/merge`, { sha: mr.headSha, ...(opts.squash ? { merge_method: "squash" } : {}) });
  }

  async closeMergeRequest(mr: MrInfo) {
    await this.api("PATCH", `/repos/${mr.projectPath}/pulls/${mr.iid}`, { state: "closed" });
  }

  gitAuth(): GitAuth {
    if (!this.token) return { secrets: [] };
    const b64 = Buffer.from(`x-access-token:${this.token}`).toString("base64");
    return { header: `Authorization: Basic ${b64}`, secrets: [this.token, b64] };
  }
}
