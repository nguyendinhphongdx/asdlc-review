import type { InboxDto, InboxItemDto } from "@mrd/contracts";
import type { Logger } from "../kernel/logger.js";
import type { DiscoverMr } from "../modules/scm/index.js";
import type { Modules } from "./modules.js";
import { toDiscussionDto, unansweredByAuthor } from "./discussion.js";
import { isPassed } from "./pass.js";
import { triage } from "./inbox-triage.js";
import { commentWantsReview, latestHumanNote } from "./workflows/comment-trigger.js";
import type { StopOutdated } from "./workflows/supersede.js";
import { toSnapshot } from "./workflows/mappers.js";
import { syncAvatars } from "./workflows/sync-avatars.js";
import { matchesBranch, type RequestReview } from "./workflows/request-review.js";

interface Cached { repoPath: string; mrs: DiscoverMr[]; merged: DiscoverMr[] }

/** Chỉ liệt kê MR merge gần đây: cũ hơn đã có ở lịch sử. */
const MERGED_DAYS = 14;

/**
 * Hộp MR đang mở, xếp theo ai phải làm bước tiếp (xem `inbox-triage.ts`). Poller (hoặc nút "Làm mới") kéo MR đang mở của các repo đã thêm về bộ nhớ;
 * danh sách trả ra mọi MR đang mở kèm nhóm việc. `sync({ review })` chỉ tự xếp hàng
 * review khi `review = true` (chế độ polling) và repo bật tự động review.
 */
export function createInbox(m: Modules, requestReview: RequestReview, log: Logger, stopOutdated?: StopOutdated, mergeWaiting?: (repoId: string, iid: number) => string | undefined) {
  const cache = new Map<string, Cached>();
  let polledAt: Date | null = null;
  let errors: InboxDto["errors"] = [];
  let polledRepos = 0;
  let inflight: Promise<{ queued: number }> | null = null;
  /** MR đang đợi yên trước khi tự review: đợi từ khi nào và dự kiến chạy lúc nào. */
  const waiting = new Map<string, { head: string; since: number; until: number }>();
  /** Số phản hồi chưa trả lời, tính lại chỉ khi MR có cập nhật hoặc có lần review mới. */
  const replies = new Map<string, { stamp: string; count: number; latest: string }>();

  /**
   * Tác giả hay push rồi mới viết giải thích: đợi MR yên đủ `quietMin` phút mới review.
   * MR bị chạm liên tục thì sau tối đa max(60, 6 × quiet) phút vẫn chạy, không để treo mãi.
   */
  const settled = (key: string, mr: DiscoverMr, quietMin: number): boolean => {
    const now = Date.now(), quiet = quietMin * 60_000;
    const prev = waiting.get(key);
    const since = prev?.head === mr.headSha ? prev.since : now;
    const until = Math.min(mr.updatedAt.getTime() + quiet, since + Math.max(60 * 60_000, 6 * quiet));
    if (quiet && now < until) { waiting.set(key, { head: mr.headSha, since, until }); return false; }
    waiting.delete(key);
    return true;
  };

  const countReplies = async (repoId: string, platform: "gitlab" | "github", repoPath: string, mr: DiscoverMr) => {
    const key = `${repoId}:${mr.iid}`;
    const rec = await m.reviews.findMr(repoId, mr.iid);
    const last = rec ? (await m.reviews.listRuns({ mrId: rec.id, status: "succeeded", limit: 1 })).items[0] : undefined;
    if (!last) return;
    const stamp = `${mr.updatedAt.getTime()}:${last.id}`;
    if (replies.get(key)?.stamp === stamp) return;
    try {
      const d = toDiscussionDto(await m.scm.listDiscussion(platform, repoPath, mr.iid), mr.authorUsername, [m.publisher.summaryMarker, m.publisher.inlineMarker]);
      const since = new Date(last.createdAt).toISOString();
      replies.set(key, { stamp, count: unansweredByAuthor(d.notes, since), latest: latestHumanNote(d.notes) });
    } catch (err) {
      log.warn("poll: không đọc được comment MR", { repo: repoPath, iid: mr.iid, err: String(err).slice(0, 200) });
    }
  };

  /**
   * Khớp trạng thái đã lưu với danh sách đang mở: MR biến mất là đã merge/đóng (polling không có sự kiện báo),
   * MR đang mở mà lưu là đã đóng là vừa được mở lại.
   */
  const syncState = async (repoId: string, platform: "gitlab" | "github", repoPath: string, open: Set<number>) => {
    const { items } = await m.reviews.listMrs({ repositoryId: repoId, state: "opened", limit: 200 });
    const reopened = (await m.reviews.listMrs({ repositoryId: repoId, state: "closed", limit: 100 })).items.filter((x) => open.has(x.iid));
    for (const rec of [...items.filter((x) => !open.has(x.iid)).slice(0, 30), ...reopened]) {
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
        await syncState(repo.id, platform, repo.fullPath, new Set(mrs.map((x) => x.iid)));
        for (const mr of mrs) await countReplies(repo.id, platform, repo.fullPath, mr);
        if (review && repo.autoReview) {
          const quietMin = await m.settings.get("autoReviewQuietMin");
          for (const mr of mrs) {
            const rec = await m.reviews.findMr(repo.id, mr.iid);
            // Commit này đã có lần chạy thì không có gì phải đợi.
            const key = `${repo.id}:${mr.iid}`;
            // Đang review commit cũ mà MR đã đi tiếp: dừng ngay cho đỡ tốn, lượt mới chạy khi MR yên.
            if (rec && !mr.draft && (!repo.targetBranches || matchesBranch(repo.targetBranches, mr.targetBranch))) await stopOutdated?.(rec.id, mr.headSha);
            const answer = !!rec && (await commentWantsReview(m, rec.id, mr.headSha, replies.get(key)?.latest ?? ""));
            if ((answer || !(rec && (await m.reviews.latestRunByHead(rec.id, mr.headSha)))) && !mr.draft && !settled(key, mr, quietMin)) continue;
            const r = await requestReview({ platform, projectPath: repo.fullPath, iid: mr.iid, trigger: "poll", knownHeadSha: mr.headSha, ...(answer ? { force: true } : {}) });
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

  const base = (repoId: string, repoPath: string, mr: DiscoverMr) => ({
    repoId, repoPath, iid: mr.iid, title: mr.title, authorUsername: mr.authorUsername, webUrl: mr.webUrl,
    sourceBranch: mr.sourceBranch, targetBranch: mr.targetBranch, draft: mr.draft, flagged: false, conflicts: !!mr.conflicts, severe: 0, authorReplies: 0, updatedAt: mr.updatedAt.toISOString(), headSha: mr.headSha,
  });
  const stepsOf = (run: { status: string; commentUrl: string | null; humanReviewedAt: Date | null } | null, merged: boolean) => {
    const done = run?.status === "succeeded" ? run : null;
    return { ai: !!done, human: !!done?.humanReviewedAt, comment: !!done?.commentUrl, merged };
  };
  /** MR đã merge: nói rõ code được merge đã qua những mốc nào. */
  const mergedItem = async (repoId: string, repoPath: string, mr: DiscoverMr, mrId: string | undefined): Promise<InboxItemDto> => {
    const run = mrId ? await m.reviews.latestRunByHead(mrId, mr.headSha) : null;
    const earlier = mrId ? (await m.reviews.listRuns({ mrId, status: "succeeded", limit: 1 })).items[0] : undefined;
    const steps = stepsOf(run, true);
    const live = run && run.status !== "skipped" ? run : null;
    const reason = live && live.status !== "succeeded" ? triage({ run: { ...live, passed: false, needsHuman: false }, reviewedBefore: false, willAutoReview: false, skipped: null }).reason
      : !steps.ai ? (earlier ? "Merge với commit mới chưa review" : "Merge khi chưa review lần nào")
      : steps.human || steps.comment ? "Đã merge" : "Đã merge, bạn chưa xem";
    const status = !live ? "pending" : live.status === "succeeded" ? "reviewed" : live.status === "running" ? "running" : live.status === "queued" ? "queued" : "failed";
    return { ...base(repoId, repoPath, mr), draft: false, conflicts: false, bucket: "merged", reason, status, routing: live?.routing ?? null, runId: live?.id ?? earlier?.id, steps };
  };

  /** Lỗi nặng và kết quả đạt/chưa của lần review đúng commit hiện tại. */
  const outcomeOf = async (mrId: string, headSha: string) => {
    const last = (await m.reviews.listRuns({ mrId, status: "succeeded", limit: 1 })).items[0];
    if (!last || last.headSha !== headSha) return { severe: 0, passed: false };
    const blockers = last.findingCounts?.blocker ?? 0;
    return { severe: blockers + (last.findingCounts?.critical ?? 0), passed: isPassed(last.score, blockers, await m.settings.get("passScore")) };
  };

  return {
    /** Người dùng vừa trả lời trong app: tắt nhãn phản hồi ngay, không đợi lần poll sau. */
    answered(repoId: string, iid: number): void {
      const r = replies.get(`${repoId}:${iid}`);
      if (r) r.count = 0;
    },
    /** MR vừa đóng trong app: bỏ khỏi danh sách ngay, không đợi lần poll sau. */
    forget(repoId: string, iid: number): void {
      const c = cache.get(repoId);
      if (c) c.mrs = c.mrs.filter((x) => x.iid !== iid);
    },
    /** Gộp các lần gọi đồng thời (nút Làm mới + tick poller) thành một. */
    sync(opts: { review: boolean }): Promise<{ queued: number }> {
      inflight ??= run(opts.review).finally(() => { inflight = null; });
      return inflight;
    },
    async list(autoPolling: boolean): Promise<InboxDto> {
      const repos = new Map((await m.repos.list()).map((r) => [r.id, r]));
      const items: InboxItemDto[] = [];
      const skipDraftsDefault = await m.settings.get("skipDrafts");
      const since = Date.now() - MERGED_DAYS * 86_400_000;
      for (const [repoId, c] of cache) {
        const repo = repos.get(repoId);
        if (!repo?.enabled) continue;
        const shown = new Set<number>();
        for (const mr of c.mrs) {
          const rec = await m.reviews.findMr(repoId, mr.iid);
          // Vừa merge/đóng (nút Merge trong app, webhook) mà danh sách chưa poll lại.
          if (rec && rec.state === "closed") continue;
          if (rec && rec.state === "merged") {
            items.push(await mergedItem(repoId, c.repoPath, mr, rec.id));
            shown.add(mr.iid);
            continue;
          }
          const run = rec ? await m.reviews.latestRunByHead(rec.id, mr.headSha) : null;
          const reviewedBefore = !!rec && !run && (await m.reviews.listRuns({ mrId: rec.id, status: "succeeded", limit: 1 })).total > 0;
          const skipped = mr.draft && (repo.skipDrafts ?? skipDraftsDefault) ? "Draft, repo đang bỏ qua"
            : repo.targetBranches && !matchesBranch(repo.targetBranches, mr.targetBranch) ? "Nhánh đích ngoài phạm vi review" : null;
          const live = run && run.status !== "skipped" ? run : null;
          const outcome = live?.status === "succeeded" ? await outcomeOf(rec!.id, mr.headSha) : { severe: 0, passed: false };
          const t = triage({ run: live && { ...live, passed: outcome.passed, needsHuman: live.routing?.lane === "human" }, reviewedBefore, willAutoReview: autoPolling && repo.autoReview, skipped });
          const merge = outcome.passed ? mergeWaiting?.(repoId, mr.iid) : undefined;
          if (merge) t.reason = `${t.reason} · tự merge đợi: ${merge}`;
          const wait = waiting.get(`${repoId}:${mr.iid}`);
          if (!live && !skipped && wait?.head === mr.headSha && autoPolling && repo.autoReview) t.reason = `Đợi MR yên, tự review sau ~${Math.max(1, Math.ceil((wait.until - Date.now()) / 60_000))} phút`;
          items.push({ ...base(repoId, c.repoPath, mr), ...t, authorReplies: replies.get(`${repoId}:${mr.iid}`)?.count ?? 0, severe: outcome.severe, routing: live?.routing ?? null, runId: live?.id, steps: stepsOf(live, false), ...(live && (live.status === "queued" || live.status === "running") && live.stage ? { stage: live.stage } : {}), ...(live?.status === "failed" ? { error: live.error ?? undefined } : {}) });
        }
        for (const mr of c.merged) {
          if (shown.has(mr.iid) || mr.updatedAt.getTime() < since || (repo.targetBranches && !matchesBranch(repo.targetBranches, mr.targetBranch))) continue;
          items.push(await mergedItem(repoId, c.repoPath, mr, (await m.reviews.findMr(repoId, mr.iid))?.id));
        }
      }
      const flags = new Set((await m.reviews.listMrFlags()).map((f) => `${f.repositoryId}:${f.iid}`));
      for (const i of items) i.flagged = flags.has(`${i.repoId}:${i.iid}`);
      items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const enabled = [...repos.values()].filter((r) => r.enabled).length;
      const openMrs = [...cache.values()].reduce((n, c) => n + c.mrs.length, 0);
      return { items, polledAt: polledAt?.toISOString() ?? null, autoPolling, errors, connected: m.scm.isConfigured("gitlab"), repos: { enabled, polled: polledRepos }, openMrs };
    },
    get hasData() { return cache.size > 0; },
  };
}
export type Inbox = ReturnType<typeof createInbox>;
