import type { InboxDto, InboxItemDto } from "@mrd/contracts";
import type { Logger } from "../kernel/logger.js";
import type { DiscoverMr } from "../modules/scm/index.js";
import type { Modules } from "./modules.js";
import { triage } from "./inbox-triage.js";
import { toSnapshot } from "./workflows/mappers.js";
import { syncAvatars } from "./workflows/sync-avatars.js";
import { matchesBranch, type RequestReview } from "./workflows/request-review.js";

interface Cached { repoPath: string; mrs: DiscoverMr[]; merged: DiscoverMr[] }

/** Chỉ nhắc MR merge gần đây: cũ hơn thì không còn làm gì được. */
const MISSED_DAYS = 14;

/**
 * Hộp MR đang mở, xếp theo ai phải làm bước tiếp (xem `inbox-triage.ts`). Poller (hoặc nút "Làm mới") kéo MR đang mở của các repo đã thêm về bộ nhớ;
 * danh sách trả ra mọi MR đang mở kèm nhóm việc. `sync({ review })` chỉ tự xếp hàng
 * review khi `review = true` (chế độ polling) và repo bật tự động review.
 */
export function createInbox(m: Modules, requestReview: RequestReview, log: Logger) {
  const cache = new Map<string, Cached>();
  let polledAt: Date | null = null;
  let errors: InboxDto["errors"] = [];
  let polledRepos = 0;
  let inflight: Promise<{ queued: number }> | null = null;

  /** MR đã merge/đóng biến khỏi danh sách đang mở: cập nhật lại trạng thái đã lưu (polling không có sự kiện báo). */
  const syncClosed = async (repoId: string, platform: "gitlab" | "github", repoPath: string, open: Set<number>) => {
    const { items } = await m.reviews.listMrs({ repositoryId: repoId, state: "opened", limit: 200 });
    for (const rec of items.filter((x) => !open.has(x.iid)).slice(0, 30)) {
      try {
        const info = await m.scm.getMergeRequest(platform, repoPath, rec.iid);
        await m.reviews.upsertMr(toSnapshot(info, repoId, rec.memberId));
      } catch (err) {
        log.warn("poll: không đồng bộ được trạng thái MR", { repo: repoPath, iid: rec.iid, err: String(err).slice(0, 200) });
      }
    }
  };

  const run = async (review: boolean): Promise<{ queued: number }> => {
    let queued = 0;
    const errs: InboxDto["errors"] = [];
    let ok = 0;
    for (const repo of await m.repos.list()) {
      const platform = repo.platform as "gitlab" | "github";
      if (!repo.enabled || !m.scm.isConfigured(platform) || platform !== "gitlab") continue;
      const started = new Date();
      try {
        const mrs = await m.scm.listMrs(platform, repo.fullPath, "opened", "");
        const merged = await m.scm.listMrs(platform, repo.fullPath, "merged", "");
        cache.set(repo.id, { repoPath: repo.fullPath, mrs, merged });
        await syncClosed(repo.id, platform, repo.fullPath, new Set(mrs.map((x) => x.iid)));
        if (review && repo.autoReview) {
          for (const mr of mrs) {
            const r = await requestReview({ platform, projectPath: repo.fullPath, iid: mr.iid, trigger: "poll", knownHeadSha: mr.headSha });
            if (r.status === "queued") queued++;
          }
        }
        await m.repos.markPolled(repo.id, started);
        ok++;
      } catch (err) {
        errs.push({ repo: repo.fullPath, message: String(err).slice(0, 200) });
        log.warn("poll repo lỗi", { repo: repo.fullPath, err: String(err).slice(0, 200) });
      }
    }
    errors = errs;
    await syncAvatars(m, log).catch((err) => log.warn("poll: đồng bộ ảnh đại diện lỗi", { err: String(err).slice(0, 200) }));
    polledRepos = ok;
    if (!m.scm.isConfigured("gitlab")) log.warn("poll: GitLab chưa có token, bỏ qua (Cài đặt → Kết nối)");
    polledAt = new Date();
    if (queued) log.info("poll: đã xếp hàng review", { queued });
    return { queued };
  };

  return {
    /** Gộp các lần gọi đồng thời (nút Làm mới + tick poller) thành một. */
    sync(opts: { review: boolean }): Promise<{ queued: number }> {
      inflight ??= run(opts.review).finally(() => { inflight = null; });
      return inflight;
    },
    async list(autoPolling: boolean): Promise<InboxDto> {
      const repos = new Map((await m.repos.list()).map((r) => [r.id, r]));
      const items: InboxItemDto[] = [];
      const skipDraftsDefault = await m.settings.get("skipDrafts");
      for (const [repoId, c] of cache) {
        const repo = repos.get(repoId);
        if (!repo?.enabled) continue;
        for (const mr of c.mrs) {
          const rec = await m.reviews.findMr(repoId, mr.iid);
          const run = rec ? await m.reviews.latestRunByHead(rec.id, mr.headSha) : null;
          const reviewedBefore = !!rec && !run && (await m.reviews.listRuns({ mrId: rec.id, status: "succeeded", limit: 1 })).total > 0;
          const skipped = mr.draft && (repo.skipDrafts ?? skipDraftsDefault) ? "Draft, repo đang bỏ qua"
            : repo.targetBranches && !matchesBranch(repo.targetBranches, mr.targetBranch) ? "Nhánh đích ngoài phạm vi review" : null;
          const t = triage({ run: run && run.status !== "skipped" ? run : null, reviewedBefore, willAutoReview: autoPolling && repo.autoReview, skipped });
          items.push({
            repoId, repoPath: c.repoPath, iid: mr.iid, title: mr.title, authorUsername: mr.authorUsername, webUrl: mr.webUrl,
            sourceBranch: mr.sourceBranch, targetBranch: mr.targetBranch, draft: mr.draft, updatedAt: mr.updatedAt.toISOString(), headSha: mr.headSha,
            ...t, runId: run && run.status !== "skipped" ? run.id : undefined, ...(run && (run.status === "queued" || run.status === "running") && run.stage ? { stage: run.stage } : {}), ...(run?.status === "failed" ? { error: run.error ?? undefined } : {}),
          });
        }
      }
      const since = Date.now() - MISSED_DAYS * 86_400_000;
      for (const [repoId, c] of cache) {
        const repo = repos.get(repoId);
        if (!repo?.enabled) continue;
        for (const mr of c.merged) {
          if (mr.updatedAt.getTime() < since || (repo.targetBranches && !matchesBranch(repo.targetBranches, mr.targetBranch))) continue;
          const rec = await m.reviews.findMr(repoId, mr.iid);
          const done = rec ? (await m.reviews.listRuns({ mrId: rec.id, status: "succeeded", limit: 1 })).items[0] : undefined;
          if (done?.headSha === mr.headSha) continue;
          const run = rec ? await m.reviews.latestRunByHead(rec.id, mr.headSha) : null;
          const t = triage({ run: run && run.status !== "skipped" ? run : null, reviewedBefore: false, willAutoReview: false, skipped: null });
          items.push({
            repoId, repoPath: c.repoPath, iid: mr.iid, title: mr.title, authorUsername: mr.authorUsername, webUrl: mr.webUrl,
            sourceBranch: mr.sourceBranch, targetBranch: mr.targetBranch, draft: false, updatedAt: mr.updatedAt.toISOString(), headSha: mr.headSha,
            bucket: "missed", reason: run && run.status !== "skipped" ? t.reason : done ? "Merge với commit mới chưa review" : "Merge khi chưa review lần nào",
            status: t.status, runId: run && run.status !== "skipped" ? run.id : undefined,
          });
        }
      }
      items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const enabled = [...repos.values()].filter((r) => r.enabled).length;
      const openMrs = [...cache.values()].reduce((n, c) => n + c.mrs.length, 0);
      return { items, polledAt: polledAt?.toISOString() ?? null, autoPolling, errors, connected: m.scm.isConfigured("gitlab"), repos: { enabled, polled: polledRepos }, openMrs };
    },
    get hasData() { return cache.size > 0; },
  };
}
export type Inbox = ReturnType<typeof createInbox>;
