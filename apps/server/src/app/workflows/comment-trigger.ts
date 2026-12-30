import type { MrNoteDto } from "@mrd/contracts";
import type { Modules } from "../modules.js";

/** Trần số lượt cho cùng một commit: chặn việc qua lại vô tận (vd với bot khác) làm tốn tiền. */
const MAX_RUNS_PER_HEAD = 4;

/** Comment mới nhất của người (không phải comment app đăng), dạng ISO; "" nếu chưa có. */
export const latestHumanNote = (notes: MrNoteDto[]) => notes.reduce((t, n) => (!n.fromApp && n.createdAt > t ? n.createdAt : t), "");

/**
 * Commit này đã review rồi mà có comment mới thì có review lại không: chỉ khi MR chưa đạt ngưỡng điểm.
 * `latest` là thời điểm comment mới nhất của người.
 */
export async function commentWantsReview(m: Pick<Modules, "reviews" | "settings">, mrId: string, headSha: string, latest: string): Promise<boolean> {
  if (!latest) return false;
  const { items } = await m.reviews.listRuns({ mrId, status: "succeeded", limit: 10 });
  const last = items[0];
  if (!last || last.headSha !== headSha || last.score == null) return false;
  if (latest <= new Date(last.createdAt).toISOString() || items.filter((r) => r.headSha === headSha).length >= MAX_RUNS_PER_HEAD) return false;
  return last.score < (await m.settings.get("passScore"));
}
