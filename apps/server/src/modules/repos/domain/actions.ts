import type { LaneAction } from "@mrd/contracts";

interface Stored { routineAction: string | null; humanAction: string | null; publishComments: boolean | null }
export interface LaneActions { routineAction: LaneAction | null; humanAction: LaneAction | null }

/** Cài đặt cũ "Đăng comment lên MR" áp cho mọi MR, nên chuyển thành cùng một cách xử lý ở cả hai luồng. */
export function laneActions(r: Stored): LaneActions {
  const legacy = r.publishComments === null ? null : r.publishComments ? "comment" : "draft";
  return { routineAction: (r.routineAction as LaneAction | null) ?? legacy, humanAction: (r.humanAction as LaneAction | null) ?? legacy };
}
