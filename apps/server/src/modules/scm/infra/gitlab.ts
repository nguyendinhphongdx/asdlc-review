import { ModuleError } from "../../../kernel/errors.js";
import { isDraft } from "../domain/draft.js";
import { countDiff } from "../domain/diff.js";
import type { FileDiff, ConnectionProbe, DiscoverMr, DiscoverProject, GitAuth, ProjectProbe, InlineComment, MrInfo, OpenMrRef, PlatformClient, MergeOptions } from "../domain/types.js";

interface GlMr {
  iid: number; title: string; description: string | null; web_url: string; source_branch: string; target_branch: string;
  author: { username: string; name: string }; state: string; draft?: boolean; work_in_progress?: boolean;
  created_at: string; updated_at: string; merged_at: string | null; closed_at: string | null; sha: string;
  diff_refs: { base_sha: string; head_sha: string; start_sha: string } | null;
  squash?: boolean;
  has_conflicts?: boolean;
  merge_status?: string;
  detailed_merge_status?: string;
  /** null khi repo fork đã bị xoá. */
  source_project_id?: number | null;
  head_pipeline?: { status: string } | null;
}
interface GlProject { id: number; path_with_namespace: string; web_url: string; http_url_to_repo: string; default_branch: string | null }

const GITLAB_WAIT: Record<string, string> = { ci_still_running: "pipeline đang chạy", ci_must_pass: "pipeline chưa đạt", not_approved: "chưa đủ phê duyệt", discussions_not_resolved: "còn luồng chưa giải quyết", need_rebase: "cần rebase", conflict: "đang xung đột", requested_changes: "có người yêu cầu sửa", draft_status: "đang là nháp", checking: "GitLab đang kiểm tra", unchecked: "GitLab đang kiểm tra" };

/** Chỉ cho merge khi GitLab báo merge được VÀ pipeline của commit đầu (nếu có) đã xanh, kể cả khi dự án không bắt buộc. */
function gitlabBlocker(mr: GlMr): string | null {
  const ci = mr.head_pipeline?.status;
  if (ci && ci !== "success") return ["created", "pending", "running", "preparing", "waiting_for_resource", "scheduled"].includes(ci) ? "pipeline đang chạy" : `pipeline ${ci === "failed" ? "lỗi" : `ở trạng thái ${ci}`}`;
  const s = mr.detailed_merge_status ?? (mr.merge_status === "can_be_merged" ? "mergeable" : mr.merge_status);
  return s === "mergeable" ? null : GITLAB_WAIT[s ?? ""] ?? `GitLab chưa cho merge (${s ?? "không rõ"})`;
}

export class GitLabClient implements PlatformClient {
  private baseUrl: string;
  constructor(baseUrl: string, private token: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }
  isConfigured() { return Boolean(this.token); }

  private async api<T>(method: string, pathname: string, body?: unknown): Promise<{ data: T; headers: Headers }> {
    if (!this.token) throw new ModuleError("scm", "not_configured", "Chưa cấu hình token GitLab");
    const res = await fetch(`${this.baseUrl}/api/v4${pathname}`, {
      method,
      headers: { "PRIVATE-TOKEN": this.token, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    }).catch((e: unknown) => {
      throw new ModuleError("scm", "upstream_error", `unreachable: ${this.baseUrl} (${e instanceof Error ? e.message : String(e)})`);
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new ModuleError("scm", res.status === 404 ? "not_found" : res.status === 401 || res.status === 403 ? "unauthorized" : res.status === 400 ? "invalid_input" : "upstream_error", `GitLab ${method} ${pathname} → ${res.status}: ${text.slice(0, 400)}`);
    }
    return { data: (res.status === 204 ? undefined : await res.json()) as T, headers: res.headers };
  }
  private pid = (p: string) => encodeURIComponent(p);

  async getMergeRequest(projectPath: string, iid: number): Promise<MrInfo> {
    const pid = this.pid(projectPath);
    const [{ data: mr }, { data: project }, commits] = await Promise.all([
      this.api<GlMr>("GET", `/projects/${pid}/merge_requests/${iid}`),
      this.api<GlProject>("GET", `/projects/${pid}`),
      this.api<unknown[]>("GET", `/projects/${pid}/merge_requests/${iid}/commits?per_page=100`),
    ]);
    return {
      platform: "gitlab",
      projectPath: project.path_with_namespace,
      projectId: String(project.id),
      projectWebUrl: project.web_url,
      defaultBranch: project.default_branch,
      cloneUrl: project.http_url_to_repo,
      iid: mr.iid,
      title: mr.title,
      description: mr.description ?? "",
      webUrl: mr.web_url,
      sourceBranch: mr.source_branch,
      targetBranch: mr.target_branch,
      authorUsername: mr.author.username,
      authorName: mr.author.name,
      squash: Boolean(mr.squash),
      conflicts: Boolean(mr.has_conflicts),
      mergeBlocker: gitlabBlocker(mr),
      pipeline: !mr.head_pipeline ? "none" : mr.head_pipeline.status === "success" ? "passed" : "not_passed",
      ...(mr.source_project_id !== undefined ? { fromFork: mr.source_project_id !== project.id } : {}),
      state: mr.state === "merged" ? "merged" : mr.state === "opened" ? "opened" : "closed",
      draft: isDraft(mr.draft ?? mr.work_in_progress, mr.title),
      createdAt: new Date(mr.created_at),
      mergedAt: mr.merged_at ? new Date(mr.merged_at) : null,
      closedAt: mr.closed_at ? new Date(mr.closed_at) : null,
      headSha: mr.diff_refs?.head_sha ?? mr.sha,
      baseSha: mr.diff_refs?.base_sha ?? null,
      startSha: mr.diff_refs?.start_sha ?? null,
      headRef: `refs/merge-requests/${mr.iid}/head`,
      commits: Number(commits.headers.get("x-total")) || commits.data.length,
    };
  }

  async userAvatar(username: string) {
    const { data } = await this.api<{ avatar_url?: string | null }[]>("GET", `/users?username=${encodeURIComponent(username)}`);
    return data[0]?.avatar_url ?? null;
  }

  async getDiffs(projectPath: string, iid: number): Promise<FileDiff[]> {
    type D = { old_path: string; new_path: string; new_file: boolean; renamed_file: boolean; deleted_file: boolean; diff: string; too_large?: boolean; collapsed?: boolean };
    const pid = this.pid(projectPath);
    const all: D[] = [];
    for (let page = 1; page <= 10; page++) {
      const { data } = await this.api<D[]>("GET", `/projects/${pid}/merge_requests/${iid}/diffs?per_page=100&page=${page}`);
      all.push(...data);
      if (data.length < 100) break;
    }
    return all.map((d) => countDiff({ path: d.new_path, oldPath: d.renamed_file ? d.old_path : null, status: d.new_file ? "added" : d.deleted_file ? "deleted" : d.renamed_file ? "renamed" : "modified", diff: d.diff ?? "", truncated: Boolean(d.too_large || d.collapsed) && !d.diff }));
  }

  async listOpen(projectPath: string, updatedAfter?: Date): Promise<OpenMrRef[]> {
    const qs = new URLSearchParams({ state: "opened", per_page: "100", order_by: "updated_at" });
    if (updatedAfter) qs.set("updated_after", updatedAfter.toISOString());
    const { data } = await this.api<GlMr[]>("GET", `/projects/${this.pid(projectPath)}/merge_requests?${qs}`);
    return data.map((m) => ({ iid: m.iid, headSha: m.sha, updatedAt: new Date(m.updated_at), draft: isDraft(m.draft ?? m.work_in_progress, m.title) }));
  }

  /** Repo mà token là thành viên, mới hoạt động trước; `search` lọc theo tên/đường dẫn. */
  async searchProjects(search: string): Promise<DiscoverProject[]> {
    const qs = new URLSearchParams({ membership: "true", simple: "true", order_by: "last_activity_at", sort: "desc", per_page: "20" });
    if (search.trim()) qs.set("search", search.trim());
    const { data } = await this.api<Array<{ path_with_namespace: string; name_with_namespace: string; web_url: string; last_activity_at?: string }>>("GET", `/projects?${qs}`);
    return data.map((p) => ({ path: p.path_with_namespace, name: p.name_with_namespace, webUrl: p.web_url, lastActivityAt: p.last_activity_at ? new Date(p.last_activity_at) : null }));
  }

  async listMrs(projectPath: string, state: "opened" | "merged" | "all", search: string): Promise<DiscoverMr[]> {
    const qs = new URLSearchParams({ state, per_page: state === "opened" && !search.trim() ? "100" : "30", order_by: "updated_at", sort: "desc" });
    if (search.trim()) qs.set("search", search.trim());
    // GitLab tính xung đột lười: không yêu cầu tính lại thì MR cũ có thể báo "không xung đột" sai.
    if (state === "opened") qs.set("with_merge_status_recheck", "true");
    const { data } = await this.api<GlMr[]>("GET", `/projects/${this.pid(projectPath)}/merge_requests?${qs}`);
    return data.map((m) => ({
      iid: m.iid, title: m.title, authorUsername: m.author.username, webUrl: m.web_url, sourceBranch: m.source_branch, targetBranch: m.target_branch,
      state: m.state === "merged" ? "merged" : m.state === "closed" ? "closed" : "opened", draft: isDraft(m.draft ?? m.work_in_progress, m.title), updatedAt: new Date(m.updated_at), headSha: m.sha, conflicts: Boolean(m.has_conflicts),
    }));
  }

  async listDiscussion(projectPath: string, iid: number) {
    type N = { id: number; body: string; system: boolean; created_at: string; author: { username: string; name: string }; position?: { new_path?: string; new_line?: number | null; old_line?: number | null } | null; resolvable?: boolean; resolved?: boolean };
    const base = `/projects/${this.pid(projectPath)}/merge_requests/${iid}`;
    const threads: { id: string; notes: N[] }[] = [];
    for (let page = 1; page <= 5; page++) {
      const { data } = await this.api<{ id: string; notes: N[] }[]>("GET", `${base}/discussions?per_page=100&page=${page}`);
      threads.push(...data);
      if (data.length < 100) break;
    }
    const { data: commits } = await this.api<{ id: string; title: string; author_name: string; created_at: string }[]>("GET", `${base}/commits?per_page=100`);
    return {
      notes: threads.flatMap((t) => t.notes.filter((n) => !n.system).map((n) => ({
        id: String(n.id), threadId: t.id, author: n.author.username, authorName: n.author.name, body: n.body, createdAt: new Date(n.created_at),
        file: n.position?.new_path ?? null, line: n.position?.new_line ?? n.position?.old_line ?? null, resolved: n.resolvable ? Boolean(n.resolved) : null,
      }))),
      commits: commits.map((c) => ({ sha: c.id, title: c.title, author: c.author_name, createdAt: new Date(c.created_at) })).reverse(),
    };
  }

  async upsertSummaryNote(mr: MrInfo, body: string, marker: string) {
    const base = `/projects/${this.pid(mr.projectPath)}/merge_requests/${mr.iid}/notes`;
    const { data: notes } = await this.api<{ id: number; body: string }[]>("GET", `${base}?per_page=100&sort=desc`);
    const existing = notes.find((n) => n.body.includes(marker));
    const { data } = existing ? await this.api<{ id: number }>("PUT", `${base}/${existing.id}`, { body }) : await this.api<{ id: number }>("POST", base, { body });
    return `${mr.webUrl}#note_${data.id}`;
  }

  async postInline(mr: MrInfo, c: InlineComment) {
    if (!mr.baseSha || !mr.startSha) return false;
    try {
      await this.api("POST", `/projects/${this.pid(mr.projectPath)}/merge_requests/${mr.iid}/discussions`, {
        body: c.body,
        position: { position_type: "text", base_sha: mr.baseSha, start_sha: mr.startSha, head_sha: mr.headSha, new_path: c.file, old_path: c.file, new_line: c.line },
      });
      return true;
    } catch (err) {
      if (err instanceof ModuleError && err.code === "invalid_input") return false; // dòng không thuộc diff
      throw err;
    }
  }

  async reply(mr: MrInfo, body: string) {
    await this.api("POST", `/projects/${this.pid(mr.projectPath)}/merge_requests/${mr.iid}/notes`, { body });
  }

  async replyThread(mr: MrInfo, threadId: string, body: string) {
    await this.api("POST", `/projects/${this.pid(mr.projectPath)}/merge_requests/${mr.iid}/discussions/${encodeURIComponent(threadId)}/notes`, { body });
  }

  async mergeMergeRequest(mr: MrInfo, opts: MergeOptions = {}) {
    // Không truyền `squash` thì GitLab theo thiết lập của MR/dự án.
    await this.api("PUT", `/projects/${this.pid(mr.projectPath)}/merge_requests/${mr.iid}/merge`, { sha: mr.headSha, ...(opts.squash === undefined ? {} : { squash: opts.squash }) });
  }

  async closeMergeRequest(mr: MrInfo) {
    await this.api("PUT", `/projects/${this.pid(mr.projectPath)}/merge_requests/${mr.iid}`, { state_event: "close" });
  }

  /** Gọi /user, /personal_access_tokens/self, /projects để biết token dùng được không. Không ném lỗi. */
  async probe(): Promise<ConnectionProbe> {
    if (!this.token) return { ok: false, error: { code: "not_configured", message: "Chưa có token GitLab" } };
    let user: { username: string; name: string };
    try {
      user = (await this.api<{ username: string; name: string }>("GET", "/user")).data;
    } catch (err) {
      return { ok: false, error: classify(err) };
    }
    let scopes: string[] | undefined;
    let expiresAt: string | null | undefined;
    try {
      const { data } = await this.api<{ scopes: string[]; expires_at: string | null; active?: boolean; revoked?: boolean }>("GET", "/personal_access_tokens/self");
      scopes = data.scopes;
      expiresAt = data.expires_at;
      if (data.revoked || data.active === false) return { ok: false, user, scopes, expiresAt, error: { code: "expired", message: "Token đã bị thu hồi hoặc hết hạn" } };
    } catch {
      // Group/Project token hoặc bản GitLab cũ có thể không có endpoint này: bỏ qua, kiểm tra bằng các lời gọi sau.
    }
    if (scopes && !scopes.includes("api")) return { ok: false, user, scopes, expiresAt, error: { code: "missing_scope", message: `Token thiếu scope "api" (đang có: ${scopes.join(", ") || "không"})` } };
    let projectCount = 0;
    try {
      const { data, headers } = await this.api<unknown[]>("GET", "/projects?membership=true&per_page=1");
      projectCount = Number(headers.get("x-total")) || data.length;
    } catch (err) {
      return { ok: false, user, scopes, expiresAt, error: classify(err) };
    }
    if (projectCount === 0) return { ok: false, user, scopes, expiresAt, projectCount, error: { code: "no_projects", message: "Token không truy cập được repo nào" } };
    return { ok: true, user, scopes, expiresAt, projectCount };
  }

  async probeProject(projectPath: string): Promise<ProjectProbe> {
    try {
      const { data } = await this.api<GlProject & { permissions?: { project_access?: { access_level: number } | null; group_access?: { access_level: number } | null } }>("GET", `/projects/${this.pid(projectPath)}`);
      const level = Math.max(data.permissions?.project_access?.access_level ?? 0, data.permissions?.group_access?.access_level ?? 0);
      return { ok: true, fullPath: data.path_with_namespace, webUrl: data.web_url, defaultBranch: data.default_branch, canCreateWebhook: level >= 40 };
    } catch (err) {
      const e = classify(err);
      return { ok: false, error: e.code === "unauthorized" ? "Token không có quyền truy cập repo này" : e.code === "unknown" ? "Không tìm thấy repo (kiểm tra đường dẫn và quyền của token)" : e.message };
    }
  }

  async ensureWebhook(projectPath: string, url: string, secret: string): Promise<void> {
    const base = `/projects/${this.pid(projectPath)}/hooks`;
    const payload = { url, token: secret, merge_requests_events: true, note_events: true, push_events: false, enable_ssl_verification: url.startsWith("https://") };
    const { data: hooks } = await this.api<{ id: number; url: string }[]>("GET", `${base}?per_page=100`);
    const existing = hooks.find((h) => h.url === url);
    if (existing) await this.api("PUT", `${base}/${existing.id}`, payload);
    else await this.api("POST", base, payload);
  }

  gitAuth(): GitAuth {
    if (!this.token) return { secrets: [] };
    const b64 = Buffer.from(`oauth2:${this.token}`).toString("base64");
    return { header: `Authorization: Basic ${b64}`, secrets: [this.token, b64] };
  }
}

function classify(err: unknown): NonNullable<ConnectionProbe["error"]> {
  const msg = err instanceof Error ? err.message : String(err);
  if (err instanceof ModuleError) {
    if (err.code === "unauthorized") return { code: msg.includes("→ 403") ? "missing_scope" : "unauthorized", message: msg.includes("→ 403") ? "Token không đủ quyền (thiếu scope api?)" : "Token sai hoặc đã hết hạn" };
    if (msg.includes("unreachable:")) return { code: "unreachable", message: "Không kết nối được tới GitLab (kiểm tra URL/mạng)" };
  }
  const status = msg.match(/→ (\d{3})/)?.[1];
  if (status === "429") return { code: "unknown", message: "GitLab đang giới hạn tần suất (HTTP 429) — đợi vài phút rồi thử lại" };
  if (status === "404") return { code: "unknown", message: "Không tìm thấy API GitLab (HTTP 404) — kiểm tra URL, chỉ nhập địa chỉ gốc như https://gitlab.com" };
  if (status && status.startsWith("5")) return { code: "unknown", message: `GitLab báo lỗi máy chủ (HTTP ${status})` };
  return { code: "unknown", message: status ? `GitLab trả về HTTP ${status}` : "Lỗi không xác định từ GitLab" };
}
