import type { MemberMonthDto, MemberStatsDto } from "@mrd/contracts";
import type { HistoryMr } from "../ports.js";

/** Điểm lần nộp đầu từ mức này (hạng B) coi là đạt tốt. */
export const GOOD_SCORE = 80;

const round1 = (n: number) => Math.round(n * 10) / 10;
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return round1(s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2);
};
const firstScore = (m: HistoryMr) => m.runs[0]!.score;
/** Chạy lại trên cùng commit không tính: chỉ tính khi code đã đổi rồi mới review lại. */
const reReviewed = (m: HistoryMr) => new Set(m.runs.map((r) => r.headSha)).size > 1;

export function computeStats(history: HistoryMr[]): MemberStatsDto {
  const mrs = history.filter((m) => m.runs.length);
  const scores = mrs.map(firstScore).filter((s): s is number => s !== null);
  const hours = mrs.filter((m) => m.mergedAt).map((m) => (m.mergedAt!.getTime() - m.openedAt.getTime()) / 3_600_000);
  return {
    mrs: mrs.length, scored: scores.length, good: scores.filter((s) => s >= GOOD_SCORE).length,
    reReviewed: mrs.filter(reReviewed).length, merged: hours.length, medianHoursToMerge: median(hours),
    avgScore: scores.length ? round1(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
  };
}

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** `count` tháng gần nhất (kể cả tháng không có MR, để biểu đồ không nhảy cóc), gom theo ngày mở MR. */
export function computeMonths(history: HistoryMr[], now: Date, count = 6): MemberMonthDto[] {
  return Array.from({ length: count }, (_, i) => {
    const month = monthOf(new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 1));
    return { month, ...computeStats(history.filter((m) => monthOf(m.openedAt) === month)) };
  });
}
