import { SEVERITY_RANK, type DesignReviewDto, type Finding, type Rubric } from "@mrd/contracts";
import type { AnalysisApi } from "../../modules/analysis/index.js";
import { verifyEvidence } from "./evidence.js";
import { designFindings } from "./review-areas.js";

/** Hai finding cách nhau quá số dòng này thì coi là hai chỗ khác nhau. */
const NEAR_LINES = 40;
const MIN_SHARED = 4;
const MIN_OVERLAP = 0.6;
/** Gần như cùng dòng thì so cả phần giải thích, vì hai lượt hay đặt tiêu đề khác nhau cho cùng một lỗi. */
const SAME_SPOT_LINES = 3;
const MIN_SHARED_TEXT = 12;
const MIN_OVERLAP_TEXT = 0.5;

const titleWords = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ?? []);

const overlap = (a: Set<string>, b: Set<string>) => {
  const common = [...a].filter((w) => b.has(w)).length;
  return { common, ratio: common / Math.max(1, Math.min(a.size, b.size)) };
};

/** `a` và `b` cùng nói một vấn đề: cùng file, và hoặc tiêu đề giống nhau ở gần dòng nhau, hoặc gần như cùng dòng và nội dung giống nhau. */
export function sameProblem(a: Finding, b: Finding): boolean {
  if (!a.file || a.file !== b.file || a.kind === "praise" || b.kind === "praise") return false;
  const gap = a.lineStart && b.lineStart ? Math.abs(a.lineStart - b.lineStart) : null;
  if (gap !== null && gap > NEAR_LINES) return false;
  const byTitle = overlap(titleWords(a.title), titleWords(b.title));
  if (byTitle.common >= MIN_SHARED && byTitle.ratio >= MIN_OVERLAP) return true;
  if (gap === null || gap > SAME_SPOT_LINES) return false;
  const byText = overlap(titleWords(`${a.title} ${a.why}`), titleWords(`${b.title} ${b.why}`));
  return byText.common >= MIN_SHARED_TEXT && byText.ratio >= MIN_OVERLAP_TEXT;
}

/**
 * Gộp finding AI nói cùng một vấn đề (giữa các lượt, và giữa lần này với kết quả giữ lại từ lần trước) để không trừ điểm
 * và đăng comment hai lần. Giữ bản đứng trước nhưng lấy mức nặng hơn; lỗi có dẫn chứng thay cho câu hỏi.
 */
export function mergeRepeated(findings: Finding[]): { findings: Finding[]; repeated: Finding[] } {
  const kept: Finding[] = [], repeated: Finding[] = [];
  for (const f of findings) {
    const at = kept.findIndex((o) => sameProblem(f, o));
    const o = kept[at];
    if (!o) { kept.push(f); continue; }
    if (o.kind !== "issue" && f.kind === "issue") { kept[at] = f; repeated.push(o); continue; }
    if (o.kind === "issue" && f.kind === "issue" && SEVERITY_RANK[f.severity] > SEVERITY_RANK[o.severity]) kept[at] = { ...o, severity: f.severity };
    repeated.push(f);
  }
  return { findings: kept, repeated };
}

/** Rule của bộ dò TODO/FIXME (`modules/analysis`). */
const TODO_RULE = "COR-06";

/** TODO/FIXME do phân tích tĩnh tìm ra: bỏ chỗ AI đã nói tới, các chỗ còn lại gom thành một mục có liệt kê vị trí. */
export function groupTodos(statics: Finding[], ai: Finding[]): Finding[] {
  const isTodo = (f: Finding) => f.source === "static" && f.ruleId === TODO_RULE;
  const covered = (t: Finding) => ai.some((f) => f.kind !== "praise" && f.file === t.file && f.lineStart && t.lineStart && Math.abs(f.lineStart - t.lineStart) <= SAME_SPOT_LINES);
  const [first, ...rest] = statics.filter((f) => isTodo(f) && !covered(f));
  const others = statics.filter((f) => !isTodo(f));
  if (!first) return others;
  const more = rest.length ? ` Còn ${rest.length} chỗ khác: ${rest.slice(0, 10).map((f) => `\`${f.file}:${f.lineStart}\``).join(", ")}${rest.length > 10 ? ", …" : ""}.` : "";
  return [...others, { ...first, why: `${first.why}${more}` }];
}

/** Danh sách finding cuối cùng của lượt review, đã gộp trùng: phân tích tĩnh trước, rồi AI. */
export function mergeFindings(statics: Finding[], ai: Finding[], emit: (level: "info", message: string) => void): Finding[] {
  const own = mergeRepeated(ai);
  if (own.repeated.length) emit("info", `Gộp ${own.repeated.length} finding trùng: ${own.repeated.slice(0, 5).map((d) => d.title).join("; ")}`);
  return [...groupTodos(statics, own.findings), ...own.findings];
}

/** Vấn đề AI nêu mà không chỉ ra được code trong checkout thì thành câu hỏi: vẫn hiện cho tác giả, không trừ điểm. */
export const askWhenUnproven = (f: Finding): Finding =>
  f.kind !== "issue" || (f.file && f.evidence) ? f : { ...f, kind: "question", question: f.question?.trim() || [f.title, f.why].filter((s) => s.trim()).join(". ") };

/** Ghép finding AI của mọi lượt: đối chiếu dẫn chứng với checkout rồi hạ mục không có dẫn chứng thành câu hỏi. */
export async function collectAiFindings(i: {
  dir: string; changed: ReadonlySet<string>; anchor: AnalysisApi["anchorEvidence"]; rubric: Rubric;
  main: Finding[]; byArea: Finding[]; design: DesignReviewDto | null; statics: Finding[];
  emit: (level: "info" | "warn", message: string) => void;
}): Promise<{ byArea: Finding[]; design: Finding[]; main: Finding[] }> {
  const main = await verifyEvidence(i.dir, i.main, i.changed, i.anchor);
  const area = await verifyEvidence(i.dir, i.byArea, i.changed, i.anchor);
  const dropped = [...main.dropped, ...area.dropped];
  if (dropped.length) i.emit("warn", `Bỏ ${dropped.length} finding vì không tìm thấy dẫn chứng trong code: ${dropped.slice(0, 5).map((d) => `${d.title} (${d.file})`).join("; ")}`);
  const design = designFindings(i.design, i.rubric, [...i.statics, ...area.findings, ...main.findings]);
  const out = { byArea: area.findings.map(askWhenUnproven), design, main: main.findings.map(askWhenUnproven) };
  const asked = [...out.byArea, ...design, ...out.main].filter((f) => f.kind === "question").length - [...area.findings, ...main.findings].filter((f) => f.kind === "question").length;
  if (asked > 0) i.emit("info", `${asked} vấn đề không kèm dẫn chứng trong code: chuyển thành câu hỏi, không trừ điểm`);
  return out;
}
