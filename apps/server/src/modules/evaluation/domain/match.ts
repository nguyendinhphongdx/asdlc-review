import { SEVERITY_RANK, type FindingKind, type Severity } from "@mrd/contracts";
import type { GoldenCase, Label } from "./case.js";

/** Phần của một finding mà bộ đo cần. */
export interface ObservedFinding {
  source: "ai" | "static";
  kind: FindingKind;
  severity: Severity;
  ruleId: string | null;
  title: string;
  file: string | null;
  line: number | null;
  why: string;
  question: string | null;
  suggestion: string | null;
}

export interface DefectOutcome {
  id: string;
  title: string;
  level: "design" | "code";
  /** `asked`: có nhắc tới nhưng chỉ là câu hỏi nên không trừ điểm. */
  status: "found" | "asked" | "missed";
  /** null khi chưa nêu thành vấn đề. */
  severityOk: boolean | null;
}

export interface Judgement {
  defects: DefectOutcome[];
  /** Vấn đề do AI nêu, chia theo nhãn; tổng các nhóm là số vấn đề AI nêu. */
  ai: { correct: number; acceptable: number; duplicate: number; traps: { id: string; title: string }[]; unlabelled: ObservedFinding[] };
}

/** Lệch quá số dòng này thì coi là chỗ khác. */
const NEAR_LINES = 5;

/** Finding nói về nhãn này: đúng file, và hoặc lời giải thích khớp từ khoá, hoặc trùng rule ở sát dòng đã gán. */
export function matchesLabel(f: ObservedFinding, l: Label): boolean {
  if (f.file && !l.files.includes(f.file)) return false;
  const text = [f.title, f.why, f.question, f.suggestion].filter(Boolean).join("\n");
  if (l.keywords.some((k) => new RegExp(k, "iu").test(text))) return true;
  return f.file === l.files[0] && f.ruleId !== null && l.rules.includes(f.ruleId) && f.line !== null && l.line !== undefined && Math.abs(f.line - l.line) <= NEAR_LINES;
}

/**
 * Ghép một-một nhiều nhất có thể giữa nhãn và finding (đường tăng), để kết quả không phụ thuộc thứ tự
 * và một finding chung chung không được tính cho nhiều lỗi. Trả chỉ số finding theo từng nhãn.
 */
export function assign(labels: readonly Label[], findings: readonly ObservedFinding[]): (number | null)[] {
  const owner = new Map<number, number>();
  const tryLabel = (li: number, seen: Set<number>): boolean => {
    for (const [fi, f] of findings.entries()) {
      if (seen.has(fi) || !matchesLabel(f, labels[li]!)) continue;
      seen.add(fi);
      const current = owner.get(fi);
      if (current === undefined || tryLabel(current, seen)) { owner.set(fi, li); return true; }
    }
    return false;
  };
  labels.forEach((_, li) => tryLabel(li, new Set()));
  const out: (number | null)[] = labels.map(() => null);
  for (const [fi, li] of owner) out[li] = fi;
  return out;
}

/** So kết quả review với nhãn của case. Thuần, tất định. */
export function judge(c: Pick<GoldenCase, "expected" | "acceptable" | "traps">, findings: readonly ObservedFinding[]): Judgement {
  const issues = findings.filter((f) => f.kind === "issue");
  const questions = findings.filter((f) => f.kind === "question");
  const hits = assign(c.expected, issues);
  const pending = c.expected.filter((_, i) => hits[i] === null);
  const asked = new Set(assign(pending, questions).flatMap((fi, i) => (fi === null ? [] : [pending[i]!.id])));
  const defects = c.expected.map((e, i): DefectOutcome => {
    const hit = hits[i] == null ? null : issues[hits[i]!]!;
    return {
      id: e.id, title: e.title, level: e.level, status: hit ? "found" : asked.has(e.id) ? "asked" : "missed",
      severityOk: hit ? SEVERITY_RANK[hit.severity] >= SEVERITY_RANK[e.minSeverity] : null,
    };
  });

  const used = new Set(hits);
  const ai: Judgement["ai"] = { correct: 0, acceptable: 0, duplicate: 0, traps: [], unlabelled: [] };
  for (const [i, f] of issues.entries()) {
    if (f.source !== "ai") continue; // phân tích tĩnh là tất định, đã có test riêng
    if (used.has(i)) { ai.correct++; continue; }
    if (c.expected.some((e) => matchesLabel(f, e))) { ai.duplicate++; continue; }
    const trap = c.traps.find((t) => matchesLabel(f, t));
    if (trap) ai.traps.push({ id: trap.id, title: f.title });
    else if (c.acceptable.some((a) => matchesLabel(f, a))) ai.acceptable++;
    else ai.unlabelled.push(f);
  }
  return { defects, ai };
}
