import type { Logger } from "../../kernel/logger.js";
import type { MrInfo } from "../../modules/scm/index.js";
import type { Modules } from "../modules.js";
import type { ProgressHub } from "../progress.js";
import type { RunControl } from "./run-control.js";

/** Lý do dừng khi MR có commit mới: lượt cũ đang đọc code đã lỗi thời. */
export const SUPERSEDED = "Dừng vì MR có commit mới, sẽ review lại bản mới nhất";

/** Dừng các lượt đang chờ/đang chạy của MR ở commit cũ. Lượt mới do poll/webhook xếp sau khi MR yên. */
export function createStopOutdated(m: Modules, control: RunControl, hub: ProgressHub | undefined, log: Logger) {
  return async (mrId: string, headSha: string): Promise<number> => {
    const { items } = await m.reviews.listRuns({ mrId, limit: 5 });
    const outdated = items.filter((r) => (r.status === "queued" || r.status === "running") && r.headSha !== headSha);
    for (const r of outdated) {
      if (!control.abort(r.id, SUPERSEDED)) await m.reviews.cancelRun(r.id, SUPERSEDED, hub?.backlog(r.id));
      log.info("dừng lượt review đã lỗi thời", { runId: r.id });
    }
    return outdated.length;
  };
}
export type StopOutdated = ReturnType<typeof createStopOutdated>;

/** Lượt tự động vừa xong mà MR đã đi tiếp thì đừng đăng kết quả cũ. Không đọc được MR thì cứ đăng như thường. */
export async function headMoved(m: Pick<Modules, "scm">, mr: MrInfo): Promise<boolean> {
  const now = await m.scm.getMergeRequest(mr.platform, mr.projectPath, mr.iid).catch(() => null);
  return !!now && now.headSha !== mr.headSha;
}

export const stopReason = (signal: AbortSignal) => (signal.reason === SUPERSEDED ? SUPERSEDED : "Đã dừng bởi người dùng");
