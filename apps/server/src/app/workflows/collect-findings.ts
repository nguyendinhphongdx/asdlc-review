import type { DesignReviewDto, Finding, Rubric } from "@mrd/contracts";
import type { AnalysisApi } from "../../modules/analysis/index.js";
import { verifyEvidence } from "./evidence.js";
import { designFindings } from "./review-areas.js";

/** Hai finding cách nhau quá số dòng này thì coi là hai chỗ khác nhau. */
const NEAR_LINES = 40;
const MIN_SHARED = 4;
const MIN_OVERLAP = 0.6;

const titleWords = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ?? []);

/** `a` và `b` cùng nói một vấn đề: cùng file, gần dòng nhau và tiêu đề dùng phần lớn từ giống nhau. */
export function sameProblem(a: Finding, b: Finding): boolean {
  if (!a.file || a.file !== b.file || a.kind === "praise" || b.kind === "praise") return false;
  if (a.lineStart && b.lineStart && Math.abs(a.lineStart - b.lineStart) > NEAR_LINES) return false;
  const x = titleWords(a.title), y = titleWords(b.title);
  const common = [...x].filter((w) => y.has(w)).length;
  return common >= MIN_SHARED && common / Math.min(x.size, y.size) >= MIN_OVERLAP;
}

/** Lượt tổng hợp hay lặp lại lỗi mà lượt khu vực đã báo: bỏ bản lặp để không trừ điểm và đăng comment hai lần. */
export function dropRepeated(synthesis: Finding[], byArea: Finding[]): { findings: Finding[]; repeated: Finding[] } {
  const repeated = synthesis.filter((f) => byArea.some((o) => sameProblem(f, o)));
  return { findings: synthesis.filter((f) => !repeated.includes(f)), repeated };
}

/** Vấn đề AI nêu mà không chỉ ra được code trong checkout thì thành câu hỏi: vẫn hiện cho tác giả, không trừ điểm. */
export const askWhenUnproven = (f: Finding): Finding =>
  f.kind !== "issue" || (f.file && f.evidence) ? f : { ...f, kind: "question", question: f.question?.trim() || [f.title, f.why].filter((s) => s.trim()).join(". ") };

/** Ghép finding AI của mọi lượt: đối chiếu dẫn chứng với checkout, gộp trùng, rồi hạ mục không có dẫn chứng thành câu hỏi. */
export async function collectAiFindings(i: {
  dir: string; changed: ReadonlySet<string>; anchor: AnalysisApi["anchorEvidence"]; rubric: Rubric;
  main: Finding[]; byArea: Finding[]; design: DesignReviewDto | null; statics: Finding[];
  emit: (level: "info" | "warn", message: string) => void;
}): Promise<{ byArea: Finding[]; design: Finding[]; main: Finding[] }> {
  const main = await verifyEvidence(i.dir, i.main, i.changed, i.anchor);
  const area = await verifyEvidence(i.dir, i.byArea, i.changed, i.anchor);
  const dropped = [...main.dropped, ...area.dropped];
  if (dropped.length) i.emit("warn", `Bỏ ${dropped.length} finding vì không tìm thấy dẫn chứng trong code: ${dropped.slice(0, 5).map((d) => `${d.title} (${d.file})`).join("; ")}`);
  const own = dropRepeated(main.findings, area.findings);
  if (own.repeated.length) i.emit("info", `Gộp ${own.repeated.length} finding của lượt tổng hợp trùng với lượt khu vực: ${own.repeated.slice(0, 5).map((d) => d.title).join("; ")}`);
  const design = designFindings(i.design, i.rubric, [...i.statics, ...area.findings, ...own.findings]);
  const out = { byArea: area.findings.map(askWhenUnproven), design, main: own.findings.map(askWhenUnproven) };
  const asked = [...out.byArea, ...design, ...out.main].filter((f) => f.kind === "question").length - [...area.findings, ...own.findings].filter((f) => f.kind === "question").length;
  if (asked > 0) i.emit("info", `${asked} vấn đề không kèm dẫn chứng trong code: chuyển thành câu hỏi, không trừ điểm`);
  return out;
}
