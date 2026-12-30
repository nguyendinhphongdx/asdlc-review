import type { Finding, ReviewReport, Rubric } from "@mrd/contracts";
import type { MrInfo } from "../../modules/scm/index.js";
import type { ThreadReply } from "../../modules/reviewer/index.js";
import type { Modules } from "../modules.js";
import { safeReply, sameSpot, type PendingThread } from "./thread-replies.js";

/**
 * Đăng kết quả lên MR: comment tổng hợp, comment theo dòng cho vấn đề mới và câu trả lời trong các luồng.
 * Đăng lỗi không làm hỏng lượt review: trả lỗi về để ghi lại.
 */
export async function publishReview(i: {
  m: Pick<Modules, "scm" | "publisher">; mr: MrInfo; report: ReviewReport; rubric: Rubric; findings: Finding[]; previous: Pick<Finding, "file" | "ruleId" | "title">[];
  pending: PendingThread[]; replies: ThreadReply[]; botMention: string;
  /** Chỉ sửa comment tổng hợp: không thêm comment theo dòng, không trả lời luồng. */
  summaryOnly?: boolean;
}): Promise<{ commentUrl?: string; inlineCount: number; error: string | null }> {
  const { m, mr } = i;
  let commentUrl: string | undefined;
  let inlineCount = 0;
  try {
    commentUrl = await m.scm.upsertSummaryNote(mr, m.publisher.renderSummary(i.report), m.publisher.summaryMarker);
    if (i.summaryOnly) return { ...(commentUrl ? { commentUrl } : {}), inlineCount, error: null };
    // Không đăng lại inline cho vấn đề đã nêu ở lần review trước hoặc đang bàn trong một luồng.
    const key = (f: Pick<Finding, "file" | "ruleId" | "title">) => `${f.file}|${f.ruleId}|${f.title.toLowerCase()}`;
    const seen = new Set(i.previous.map(key));
    for (const d of m.publisher.renderInline(i.report, { minSeverity: i.rubric.publish.inlineMinSeverity, max: i.rubric.publish.maxInline })) {
      const f = i.findings.find((x) => x.file === d.file && x.lineStart === d.line && x.ruleId === d.ruleId);
      if (f && (seen.has(key(f)) || i.pending.some((t) => sameSpot(f, t)))) continue;
      if (await m.scm.postInline(mr, d)) inlineCount++;
    }
    for (const x of i.replies) {
      await m.scm.replyThread(mr, x.id, safeReply(x.text, i.botMention, m.publisher.inlineMarker));
      inlineCount++;
    }
    return { ...(commentUrl ? { commentUrl } : {}), inlineCount, error: null };
  } catch (err) {
    return { ...(commentUrl ? { commentUrl } : {}), inlineCount, error: String((err as Error)?.message ?? err) };
  }
}
