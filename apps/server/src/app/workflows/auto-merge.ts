import type { Logger } from "../../kernel/logger.js";
import type { MrNoteDto, Severity } from "@mrd/contracts";
import { toDiscussionDto } from "../discussion.js";
import type { Modules } from "../modules.js";
import { isPassed } from "../pass.js";
import { matchesBranch } from "./request-review.js";
import { toSnapshot } from "./mappers.js";

/** Mức lỗi chặn tự merge. Major cũng chặn: điểm một mình để lọt lỗi thiết kế (docs/PLAN-MR-ROUTING.md mục 2). */
const SERIOUS: ReadonlySet<string> = new Set<Severity>(["blocker", "critical", "major"]);

/** Người còn đang nói chuyện: luồng có người viết mà chưa giải quyết, hoặc comment của người sau lượt review. */
export function peopleWaiting(notes: MrNoteDto[], since: string): string | null {
  if (notes.some((n) => !n.fromApp && n.resolved === false)) return "còn luồng trao đổi chưa giải quyết";
  return notes.some((n) => !n.fromApp && n.createdAt > since) ? "có comment mới sau lượt review" : null;
}

/**
 * Tự merge MR của repo đã bật: chỉ khi review đúng commit hiện tại đã đạt, không còn gì chờ người và nền tảng (CI, phê duyệt) cho phép.
 * Chưa chắc chắn thì không merge; `waiting` giữ lý do để danh sách MR nói cho người dùng biết đang đợi gì.
 */
export function createAutoMerge(m: Modules, log: Logger) {
  const reasons = new Map<string, string>();
  const failed = new Set<string>();

  /** null = đã đủ điều kiện và đã gọi merge; chuỗi = lý do đợi; undefined = chưa có review đạt nên không liên quan. */
  async function tryMerge(repo: Awaited<ReturnType<Modules["repos"]["list"]>>[number], rec: { id: string; iid: number; memberId: string | null }, flagged: boolean): Promise<string | null | undefined> {
    const last = await m.reviews.latestSucceeded(rec.id);
    if (!last) return undefined;
    const serious = last.findings.filter((f) => f.kind === "issue" && SERIOUS.has(f.severity));
    if (!isPassed(last.score, serious.filter((f) => f.severity === "blocker").length, await m.settings.get("passScore"))) return undefined;
    const platform = repo.platform as "gitlab" | "github";
    const mr = await m.scm.getMergeRequest(platform, repo.fullPath, rec.iid);
    if (mr.state !== "opened") return undefined;
    if (last.headSha !== mr.headSha || (await m.reviews.latestRunByHead(rec.id, mr.headSha))?.status !== "succeeded") return "đợi review commit mới";
    if (flagged) return "MR được đánh dấu quan trọng, bạn tự merge";
    if (mr.draft) return "đang là nháp";
    if (repo.targetBranches && !matchesBranch(repo.targetBranches, mr.targetBranch)) return "nhánh đích ngoài phạm vi";
    if (serious.length) return "còn lỗi từ major trở lên";
    if (last.omittedFiles.length) return `còn ${last.omittedFiles.length} file chưa được review`;
    if (mr.conflicts) return "đang xung đột";
    if (mr.mergeBlocker !== null) return mr.mergeBlocker ?? "không rõ nền tảng có cho merge không";
    // Nền tảng cho merge cả MR không có pipeline; tự merge thì phải có bằng chứng code đã chạy qua kiểm tra.
    if (mr.pipeline !== "passed") return mr.pipeline === "none" ? "MR không có pipeline, bạn tự merge" : "chưa rõ pipeline đã đạt chưa";
    const d = toDiscussionDto(await m.scm.listDiscussion(platform, repo.fullPath, mr.iid), mr.authorUsername, [m.publisher.summaryMarker, m.publisher.inlineMarker]);
    const people = peopleWaiting(d.notes, new Date(last.createdAt).toISOString());
    if (people) return people;
    const key = `${rec.id}:${mr.headSha}`;
    if (failed.has(key)) return "lần tự merge trước bị lỗi, bạn merge tay";
    try {
      await m.scm.mergeMergeRequest(mr); // gửi kèm headSha: có commit mới chen vào thì nền tảng từ chối
    } catch (err) {
      failed.add(key);
      const error = String((err as Error)?.message ?? err).slice(0, 300);
      await m.reviews.recordComment({ mrId: rec.id, runId: last.id, source: "merge", url: mr.webUrl, excerpt: "Tự merge lỗi", error });
      log.warn("tự merge lỗi", { repo: repo.fullPath, iid: mr.iid, err: error });
      return "tự merge bị lỗi, bạn merge tay";
    }
    await m.reviews.upsertMr(toSnapshot(await m.scm.getMergeRequest(platform, repo.fullPath, mr.iid), repo.id, rec.memberId));
    await m.reviews.recordComment({ mrId: rec.id, runId: last.id, source: "merge", url: mr.webUrl, excerpt: `Tự merge vào ${mr.targetBranch}: ${last.score} điểm, pipeline và điều kiện merge đều đạt` });
    log.info("đã tự merge", { repo: repo.fullPath, iid: mr.iid, score: last.score });
    return null;
  }

  return {
    /** Lý do MR đã đạt còn chưa được tự merge (chỉ có với repo bật tự merge). */
    waiting: (repoId: string, iid: number) => reasons.get(`${repoId}:${iid}`),
    async sweep(): Promise<number> {
      let merged = 0;
      const flags = await m.reviews.listMrFlags();
      for (const repo of await m.repos.list()) {
        for (const key of reasons.keys()) if (key.startsWith(`${repo.id}:`)) reasons.delete(key);
        if (!repo.enabled || !repo.autoMerge || !m.scm.isConfigured(repo.platform as "gitlab" | "github")) continue;
        for (const rec of (await m.reviews.listMrs({ repositoryId: repo.id, state: "opened", limit: 100 })).items) {
          try {
            const why = await tryMerge(repo, rec, flags.some((f) => f.repositoryId === repo.id && f.iid === rec.iid));
            if (why === null) merged++;
            else if (why) reasons.set(`${repo.id}:${rec.iid}`, why);
          } catch (err) {
            log.warn("tự merge: không kiểm tra được MR", { repo: repo.fullPath, iid: rec.iid, err: String(err).slice(0, 200) });
          }
        }
      }
      return merged;
    },
  };
}
export type AutoMerge = ReturnType<typeof createAutoMerge>;
