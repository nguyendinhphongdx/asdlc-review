import { SEVERITY_RANK, type Finding, type RuleCheck, type RuleCheckDto } from "@mrd/contracts";

type PrevFinding = Omit<Finding, "source" | "severity" | "kind"> & { source: string; severity: string; kind: string; feedback?: string | null };

/**
 * Review tăng dần: chỉ AI đọc phần commit mới, còn kết quả cũ của file không đổi được giữ lại
 * để điểm vẫn tính trên toàn MR.
 */

/** Finding AI của lượt trước còn hiệu lực: file không nằm trong phần mới và chưa được đánh dấu xong/không đồng ý. */
export function carryOverFindings(prev: PrevFinding[], deltaFiles: ReadonlySet<string>): Finding[] {
  return prev
    .filter((f) => f.source === "ai" && f.feedback !== "fixed" && f.feedback !== "disagree" && !(f.file && deltaFiles.has(f.file)))
    .map((f): Finding => ({
      source: "ai", category: f.category, ruleId: f.ruleId, severity: f.severity as Finding["severity"], kind: f.kind as Finding["kind"],
      title: f.title, file: f.file, lineStart: f.lineStart, lineEnd: f.lineEnd, why: f.why, evidence: f.evidence,
      suggestion: f.suggestion, question: f.question, confidence: f.confidence,
    }));
}

/** Checklist AI: lấy kết quả pass/na của lượt trước (fail suy lại từ finding), rule AI vừa kiểm tra thì ghi đè. */
export function mergeChecks(prev: RuleCheckDto[], fresh: RuleCheck[]): RuleCheck[] {
  const out = new Map<string, RuleCheck>();
  for (const c of prev) if (c.status === "pass" || c.status === "na") out.set(c.ruleId, { ruleId: c.ruleId, status: c.status, note: c.note ?? "" });
  for (const c of fresh) out.set(c.ruleId, c);
  return [...out.values()];
}

/** Có dùng được kết quả lượt trước làm nền không (cùng bộ tiêu chí, có baseline hợp lệ). */
export function canBuildOn(prev: { headSha: string; frameworkId: string | null; frameworkVersion: string | null } | null, fw: { id: string; version: string }, headSha: string): boolean {
  return !!prev && prev.headSha !== headSha && prev.frameworkId === fw.id && prev.frameworkVersion === fw.version;
}

/**
 * Tóm tắt của lần review tăng dần. AI chỉ đọc phần mới nên câu "không thấy lỗi" của nó không nói về cả MR:
 * nêu trước các lỗi nặng còn mở ngoài phần mới, rồi mới tới nhận định về phần mới.
 */
export function incrementalSummary(i: { sinceSha: string; files: string[]; text: string; findings: Finding[]; language: string }): string {
  const fresh = new Set(i.files);
  const open = i.findings
    .filter((f) => f.kind === "issue" && f.confidence >= 0.4 && SEVERITY_RANK[f.severity] >= SEVERITY_RANK.major && !(f.file && fresh.has(f.file)))
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
  const en = i.language.startsWith("en"), more = open.length - 3;
  const titles = open.slice(0, 3).map((f) => `${f.title} (${f.severity})`).join("; ") + (more > 0 ? (en ? `; and ${more} more` : `; và ${more} chỗ khác`) : "");
  const sha = `\`${i.sinceSha.slice(0, 8)}\``, n = i.files.length;
  const old = !open.length ? "" : en ? `Outside the new changes, this MR still has ${open.length} serious issue(s) to handle: ${titles}.\n\n` : `Ngoài phần mới, MR còn ${open.length} vấn đề nặng chưa xử lý: ${titles}.\n\n`;
  return `${old}${en ? `New changes since ${sha} (${n} file${n === 1 ? "" : "s"})` : `Phần mới từ commit ${sha} (${n} file)`}: ${i.text}`;
}
