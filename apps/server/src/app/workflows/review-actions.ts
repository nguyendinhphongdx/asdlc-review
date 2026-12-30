import type { Logger } from "../../kernel/logger.js";
import { ModuleError } from "../../kernel/errors.js";
import type { Modules } from "../modules.js";
import type { ProgressHub } from "../progress.js";
import type { RunControl } from "./run-control.js";
import { toDiscussionDto } from "../discussion.js";
import { toSnapshot } from "./mappers.js";

/** Hành động do người dùng bấm trên trang review: đăng comment tổng hợp đã sửa, merge MR. */
export function createReviewActions(m: Modules, log: Logger, control?: RunControl, hub?: ProgressHub) {
  const info = async (mrId: string) => {
    const mr = await m.reviews.getMr(mrId);
    const repo = await m.repos.get(mr.repositoryId);
    const platform = repo.platform as "gitlab" | "github";
    return { mr, repo, platform, scm: await m.scm.getMergeRequest(platform, repo.fullPath, mr.iid) };
  };
  const actions = {
    /** Đăng (hoặc cập nhật nếu đã có) comment tổng hợp với nội dung người dùng đã sửa; ghi lại link vào run. */
    async postComment(runId: string, body: string): Promise<{ url: string | null }> {
      const text = body.trim();
      if (text.length < 5) throw new ModuleError("reviews", "invalid_input", "Nội dung comment quá ngắn");
      const run = await m.reviews.getRun(runId);
      const { scm } = await info(run.mr.id);
      const url = (await m.scm.upsertSummaryNote(scm, `${m.publisher.summaryMarker}\n${text}`, m.publisher.summaryMarker)) ?? null;
      await m.reviews.setCommentUrl(runId, url);
      await m.reviews.recordComment({ mrId: run.mr.id, runId, source: "manual", url, excerpt: text.replace(/<[^>]+>|[#*_`>|]/g, "") });
      await m.reviews.setHumanReviewed(runId, true); // tự tay đăng comment thì đương nhiên đã xem
      log.info("đăng comment tổng hợp do người dùng sửa", { runId });
      return { url };
    },
    /**
     * Dừng một lần review đang chờ/đang chạy. Đang chạy trong tiến trình này: huỷ tín hiệu, tiến trình AI bị kill và workflow tự ghi nhận
     * "đã dừng". Đang xếp hàng (hoặc run mồ côi): đánh dấu dừng ngay để worker bỏ qua khi nhận job.
     */
    async cancel(runId: string): Promise<{ status: "cancelling" | "cancelled" }> {
      const run = await m.reviews.getRun(runId);
      if (run.status !== "queued" && run.status !== "running") throw new ModuleError("reviews", "conflict", "Lần review này đã kết thúc nên không dừng được");
      if (control?.abort(runId)) { log.info("yêu cầu dừng review đang chạy", { runId }); return { status: "cancelling" }; }
      await m.reviews.cancelRun(runId, "Đã dừng bởi người dùng", hub?.backlog(runId));
      log.info("dừng review (không có tiến trình đang chạy)", { runId });
      return { status: "cancelled" };
    },
    /** Tình trạng hiện tại của MR trên nền tảng: thiết lập merge, xung đột; kèm đánh dấu quan trọng. */
    async mergeOptions(mrId: string): Promise<{ squash: boolean; commits: number; conflicts: boolean; flagged: boolean }> {
      const { mr, scm } = await info(mrId);
      const flagged = (await m.reviews.listMrFlags()).some((f) => f.repositoryId === mr.repositoryId && f.iid === mr.iid);
      return { squash: scm.squash ?? false, commits: scm.commits, conflicts: scm.conflicts ?? false, flagged };
    },
    /** Comment và commit của một MR, dùng được cả khi MR chưa review lần nào. */
    async discussion(repositoryId: string, iid: number) {
      const repo = await m.repos.get(repositoryId);
      const d = await m.scm.listDiscussion(repo.platform as "gitlab" | "github", repo.fullPath, iid);
      const author = (await m.reviews.findMr(repo.id, iid))?.authorUsername ?? (await m.scm.getMergeRequest(repo.platform as "gitlab" | "github", repo.fullPath, iid)).authorUsername;
      return toDiscussionDto(d, author, [m.publisher.summaryMarker, m.publisher.inlineMarker]);
    },
    /** Người dùng tự viết comment từ app: trả lời trong luồng, hoặc comment mới khi không có `threadId`. */
    async reply(repositoryId: string, iid: number, body: string, threadId?: string): Promise<void> {
      const text = body.trim();
      if (!text) throw new ModuleError("reviews", "invalid_input", "Chưa có nội dung");
      const repo = await m.repos.get(repositoryId);
      const scm = await m.scm.getMergeRequest(repo.platform as "gitlab" | "github", repo.fullPath, iid);
      await (threadId ? m.scm.replyThread(scm, threadId, text) : m.scm.reply(scm, text));
      const rec = await m.reviews.findMr(repo.id, iid);
      if (rec) await m.reviews.recordComment({ mrId: rec.id, source: "manual", url: scm.webUrl, excerpt: text });
      log.info("người dùng trả lời trên MR", { iid, thread: Boolean(threadId) });
    },
    async flag(repositoryId: string, iid: number, flagged: boolean): Promise<void> {
      await m.repos.get(repositoryId);
      await m.reviews.setMrFlag(repositoryId, iid, flagged);
    },
    /** Đóng MR không merge, dừng luôn review đang chờ/chạy để khỏi tốn tiền cho MR đã bỏ. */
    async close(repositoryId: string, iid: number): Promise<{ state: string }> {
      const repo = await m.repos.get(repositoryId);
      const platform = repo.platform as "gitlab" | "github";
      const scm = await m.scm.getMergeRequest(platform, repo.fullPath, iid);
      if (scm.state !== "opened") throw new ModuleError("reviews", "conflict", `MR không còn mở (${scm.state})`);
      await m.scm.closeMergeRequest(scm);
      const after = await m.scm.getMergeRequest(platform, repo.fullPath, iid);
      const rec = await m.reviews.findMr(repo.id, iid);
      // MR chưa review lần nào vẫn phải có bản ghi để việc đóng hiện trong thông báo.
      const saved = await m.reviews.upsertMr(toSnapshot(after, repo.id, rec?.memberId ?? null));
      await m.reviews.recordComment({ mrId: saved.id, source: "close", url: after.webUrl, excerpt: "Đã đóng MR, không merge" });
      if (rec) {
        for (const run of (await m.reviews.listRuns({ mrId: rec.id, limit: 5 })).items) {
          if (run.status === "queued" || run.status === "running") await actions.cancel(run.id).catch((err) => log.warn("đóng MR: không dừng được review", { runId: run.id, err: String(err).slice(0, 200) }));
        }
      }
      log.info("đóng MR", { iid, state: after.state });
      return { state: after.state };
    },
    /** Merge MR trên nền tảng (chỉ khi còn mở), rồi đồng bộ trạng thái về DB. */
    async merge(mrId: string, opts: { squash?: boolean } = {}): Promise<{ state: string }> {
      const { mr, repo, scm } = await info(mrId);
      if (scm.state !== "opened") throw new ModuleError("reviews", "conflict", `MR không còn mở (${scm.state})`);
      await m.scm.mergeMergeRequest(scm, opts);
      const after = await m.scm.getMergeRequest(scm.platform, repo.fullPath, mr.iid);
      await m.reviews.upsertMr(toSnapshot(after, repo.id, mr.memberId));
      await m.reviews.recordComment({ mrId, source: "merged", url: after.webUrl, excerpt: `Đã merge vào ${after.targetBranch}${opts.squash ? " (squash)" : ""}` });
      log.info("merge MR", { mrId, iid: mr.iid, state: after.state, squash: opts.squash });
      return { state: after.state };
    },
  };
  return actions;
}
