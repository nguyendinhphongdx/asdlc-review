export interface Dict {
  verdict: Record<string, string>; dashboard: string; leaderboard: string; status: string; noReview: string;
  rank: string; member: string; mrs: string; avg: string;
  /** Câu chữ trong comment đăng lên MR: viết như người, không nhãn hay emoji. */
  fixFirst: (n: number, blocking: boolean) => string; onlyMinor: string; clean: string; proof: string;
  more: (n: number) => string; questions: string; unsure: string; signature: string;
  partial: (n: number) => string;
}

const vi: Dict = {
  verdict: { approve: "✅ Đạt, có thể merge", comment: "💬 Có góp ý", request_changes: "❌ Cần sửa trước khi merge" },
  dashboard: "xem chi tiết", leaderboard: "Bảng xếp hạng", status: "Trạng thái review", noReview: "Chưa có review nào cho MR này.", rank: "Hạng", member: "Thành viên", mrs: "MR", avg: "Điểm TB",
  fixFirst: (n, blocking) => (blocking ? `Có ${n} chỗ nên sửa trước khi merge:` : `Có ${n} chỗ bạn nên xem lại:`),
  onlyMinor: "Không có gì chặn merge, chỉ vài góp ý nhỏ.", clean: "Mình không thấy vấn đề gì cần sửa.", proof: "Code và cách sửa",
  more: (n) => `Góp ý khác (${n})`, questions: "Mình muốn hỏi thêm:", unsure: "Mình chưa chắc, bạn kiểm tra lại giúp:", signature: "AI reviewer",
  partial: (n) => `Diff lớn quá nên mình chưa đọc ${n} file`,
};
const en: Dict = {
  verdict: { approve: "✅ Approved", comment: "💬 Comments", request_changes: "❌ Changes requested" },
  dashboard: "details", leaderboard: "Leaderboard", status: "Review status", noReview: "No review yet for this MR.", rank: "Rank", member: "Member", mrs: "MRs", avg: "Avg",
  fixFirst: (n, blocking) => (blocking ? `${n} thing${n === 1 ? "" : "s"} to fix before merging:` : `${n} thing${n === 1 ? "" : "s"} worth another look:`),
  onlyMinor: "Nothing blocking, just a few small remarks.", clean: "I found nothing that needs fixing.", proof: "Code and suggested fix",
  more: (n) => `Other remarks (${n})`, questions: "Questions:", unsure: "Not certain, please double-check:", signature: "AI reviewer",
  partial: (n) => `The diff was too large, so I did not read ${n} file(s)`,
};
export const dict = (lang: string): Dict => (lang.startsWith("en") ? en : vi);
