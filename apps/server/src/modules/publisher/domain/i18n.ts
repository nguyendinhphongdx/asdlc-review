export interface Dict {
  verdict: Record<string, string>; dashboard: string; leaderboard: string; status: string; noReview: string;
  rank: string; member: string; mrs: string; avg: string;
  /** Câu chữ trong comment đăng lên MR: viết như người, không nhãn hay emoji. */
  fixFirst: (n: number, blocking: boolean, mix: string) => string; noBlocker: string; onlyMinor: string; clean: string; proof: string;
  minor: (n: number) => string; questions: string; unsure: string; suggest: string; strengths: string; pushback: string; signature: string;
  partial: (n: number) => string;
  reviewed: (sha: string) => string;
  /** Lý do chỉ có bản tiếng Việt nên bản tiếng Anh không kèm. */
  needsHuman: (reasons: string[]) => string;
}

const vi: Dict = {
  verdict: { approve: "✅ Đạt, có thể merge", comment: "💬 Có góp ý", request_changes: "❌ Cần sửa trước khi merge" },
  dashboard: "xem chi tiết", leaderboard: "Bảng xếp hạng", status: "Trạng thái review", noReview: "Chưa có review nào cho MR này.", rank: "Hạng", member: "Thành viên", mrs: "MR", avg: "Điểm TB",
  fixFirst: (n, blocking, mix) => `Có ${n} chỗ ${blocking ? "nên sửa trước khi merge" : "bạn nên xem lại"} (${mix}):`, noBlocker: "không có blocker",
  onlyMinor: "Không có gì chặn merge, chỉ vài góp ý nhỏ.", clean: "Mình không thấy vấn đề gì cần sửa.", proof: "Code của các góp ý nhỏ",
  minor: (n) => `Góp ý nhỏ, không chặn merge (${n}):`, questions: "Mình muốn hỏi thêm:", unsure: "Mình chưa chắc, bạn kiểm tra lại giúp:", suggest: "Đề xuất:", strengths: "Phần làm tốt:",
  pushback: "Chỗ nào mình đọc sai ngữ cảnh, hoặc bạn có lý do để làm khác, cứ trả lời ngay dưới đây kèm lý do. Mình sẵn sàng rút góp ý đó.", signature: "AI reviewer",
  partial: (n) => `Diff lớn quá nên mình chưa đọc ${n} file`,
  reviewed: (sha) => `Đã review đến commit \`${sha}\`.`,
  needsHuman: (reasons) => `MR này cần người review trước khi merge: ${reasons.join("; ")}.`,
};
const en: Dict = {
  verdict: { approve: "✅ Approved", comment: "💬 Comments", request_changes: "❌ Changes requested" },
  dashboard: "details", leaderboard: "Leaderboard", status: "Review status", noReview: "No review yet for this MR.", rank: "Rank", member: "Member", mrs: "MRs", avg: "Avg",
  fixFirst: (n, blocking, mix) => `${n} thing${n === 1 ? "" : "s"} ${blocking ? "to fix before merging" : "worth another look"} (${mix}):`, noBlocker: "no blocker",
  onlyMinor: "Nothing blocking, just a few small remarks.", clean: "I found nothing that needs fixing.", proof: "Code for the minor remarks",
  minor: (n) => `Minor remarks, not blocking (${n}):`, questions: "Questions:", unsure: "Not certain, please double-check:", suggest: "Suggestion:", strengths: "Done well:",
  pushback: "If I misread the context, or you have a reason to do it differently, reply below and say why. I am happy to withdraw the point.", signature: "AI reviewer",
  partial: (n) => `The diff was too large, so I did not read ${n} file(s)`,
  reviewed: (sha) => `Reviewed up to commit \`${sha}\`.`,
  needsHuman: () => "This change needs a human review before merging.",
};
export const dict = (lang: string): Dict => (lang.startsWith("en") ? en : vi);
