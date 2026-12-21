import type { Finding, RuleCheck, RuleCheckDto } from "@mrd/contracts";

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
