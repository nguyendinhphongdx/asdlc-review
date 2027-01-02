import type { InboxBucket, InboxItemDto } from "@mrd/contracts";

export interface TriageInput {
  /** Run mới nhất ở đúng commit hiện tại (nếu có). */
  run: { status: string; passed: boolean; commentUrl: string | null; humanReviewedAt: Date | null; /** MR xếp luồng cần người: app tự comment chưa đủ, phải có người xem. */ needsHuman: boolean } | null;
  /** MR đã được review ở một commit trước đó. */
  reviewedBefore: boolean;
  /** Poller có tự xếp hàng review MR này không (đang polling và repo bật tự động). */
  willAutoReview: boolean;
  /** Lý do tự động review bỏ qua MR (draft, nhánh đích...), null nếu không bỏ qua. */
  skipped: string | null;
}

export interface Triage { bucket: InboxBucket; reason: string; status: InboxItemDto["status"] }

const at = (bucket: InboxBucket, reason: string, status: InboxItemDto["status"]): Triage => ({ bucket, reason, status });

/** Trả lời câu hỏi của người mở danh sách: MR này đang chờ ai làm gì. */
export function triage({ run, reviewedBefore, willAutoReview, skipped }: TriageInput): Triage {
  if (run?.status === "queued") return at("ai", "Đang chờ tới lượt", "queued");
  if (run?.status === "running") return at("ai", "AI đang review", "running");
  if (run?.status === "failed") return at("you", "Review bị lỗi", "failed");
  if (run?.status === "cancelled") return at("you", "Review bị dừng giữa chừng", "failed");
  if (run?.status === "succeeded") {
    if (run.needsHuman && run.commentUrl && !run.humanReviewedAt) return at("you", "Đã tự comment, cần bạn review", "reviewed");
    if (run.commentUrl) return at("commented", run.passed ? "Đã comment, đạt, chờ merge" : "Đã comment, chờ tác giả sửa", "reviewed");
    return run.humanReviewedAt ? at("seen", "Bạn đã xem, chưa comment", "reviewed") : at("you", "AI review xong, chờ bạn xem", "reviewed");
  }
  if (skipped) return at("later", skipped, "pending");
  const again = reviewedBefore ? "Có commit mới" : "Chưa review";
  return willAutoReview ? at("ai", `${again}, sắp tự review`, "pending") : at("you", reviewedBefore ? "Có commit mới, cần review lại" : again, "pending");
}
