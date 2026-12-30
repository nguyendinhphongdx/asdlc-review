/**
 * Một nơi duy nhất định nghĩa MR "đạt": từ điểm đạt trở lên và không còn lỗi blocker.
 * Đạt rồi thì MR chuyển sang chờ merge, app thôi trả lời và thôi đăng lại comment.
 */
export const isPassed = (score: number | null | undefined, blockers: number, passScore: number) => score != null && score >= passScore && blockers === 0;

/** Lượt tự động trên MR đã đạt, đã có comment và vẫn đạt: chỉ cập nhật trong app. Người bấm review thì vẫn đăng. */
export const blockerCount = (list: { kind: string; severity: string }[]) => list.filter((x) => x.kind === "issue" && x.severity === "blocker").length;

export const staysQuiet = (i: { trigger: string; passed: boolean; previousPassed: boolean; previousCommentUrl: string | null | undefined }) =>
  ["poll", "webhook", "comment"].includes(i.trigger) && i.passed && i.previousPassed && !!i.previousCommentUrl;
