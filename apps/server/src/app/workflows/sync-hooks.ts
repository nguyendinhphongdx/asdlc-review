import type { EventBus } from "../../kernel/event-bus.js";
import type { Logger } from "../../kernel/logger.js";
import type { SyncApi } from "../../modules/sync/index.js";
import type { createRequestReview } from "./request-review.js";

type RequestReview = ReturnType<typeof createRequestReview>;
const AUTO = new Set(["poll", "webhook", "comment"]);

/** Nhiều máy dùng chung dữ liệu: chỉ máy giữ quyền chạy mới tự review, để không comment trùng. Người bấm thì máy nào cũng được. */
export const onlyRunner = (sync: SyncApi, request: RequestReview): RequestReview => async (input) =>
  AUTO.has(input.trigger) && !(await sync.isRunner()) ? { status: "skipped", reason: "máy khác đang giữ quyền tự review" } : request(input);

/** Tự đẩy sau khi có review hoặc comment mới, gom nhiều sự kiện dồn dập thành một lần. */
export function autoPushAfter(events: EventBus, sync: SyncApi, log: Logger, delayMs = 20_000) {
  let timer: NodeJS.Timeout | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void sync.autoSync({ now: true }).catch((err) => log.warn("tự đẩy đồng bộ lỗi", { err: String(err).slice(0, 200) })), delayMs);
    timer.unref();
  };
  events.subscribe("reviews.run.completed", later);
  events.subscribe("reviews.comment.recorded", later);
}
