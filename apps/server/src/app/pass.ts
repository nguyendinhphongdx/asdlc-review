/**
 * Một nơi duy nhất định nghĩa MR "đạt": từ điểm đạt trở lên và không còn lỗi blocker.
 * Đạt rồi thì MR chuyển sang chờ merge, app thôi trả lời và thôi đăng comment mới,
 * chỉ sửa lại comment tổng hợp để người đọc biết commit nào đã được review.
 */
export const isPassed = (score: number | null | undefined, blockers: number, passScore: number) => score != null && score >= passScore && blockers === 0;

/** Lượt tự động trên MR đã đạt, đã có comment và vẫn đạt: chỉ sửa comment tổng hợp. Người bấm review thì đăng đầy đủ. */
export const blockerCount = (list: { kind: string; severity: string }[]) => list.filter((x) => x.kind === "issue" && x.severity === "blocker").length;

export const staysQuiet = (i: { trigger: string; passed: boolean; previousPassed: boolean; previousCommentUrl: string | null | undefined }) =>
  ["poll", "webhook", "comment"].includes(i.trigger) && i.passed && i.previousPassed && !!i.previousCommentUrl;
