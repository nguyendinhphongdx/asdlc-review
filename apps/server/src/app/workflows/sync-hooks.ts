import type { SyncApi } from "../../modules/sync/index.js";
import type { createRequestReview } from "./request-review.js";

type RequestReview = ReturnType<typeof createRequestReview>;
const AUTO = new Set(["poll", "webhook", "comment"]);

/** Nhiều máy dùng chung dữ liệu: chỉ máy giữ quyền chạy mới tự review, để không comment trùng. Người bấm thì máy nào cũng được. */
export const onlyRunner = (sync: SyncApi, request: RequestReview): RequestReview => async (input) =>
  AUTO.has(input.trigger) && !(await sync.isRunner()) ? { status: "skipped", reason: "máy khác đang giữ quyền tự review" } : request(input);
