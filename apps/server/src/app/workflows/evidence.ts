import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import type { DesignConcernDto, Finding } from "@mrd/contracts";
import type { AnalysisApi } from "../../modules/analysis/index.js";

const MAX_BYTES = 1_000_000;

/**
 * Đọc file trong checkout. `rel` do AI trả nên không tin được: chỉ nhận file thường nằm thật sự trong `dir`
 * (chặn `../`, đường dẫn tuyệt đối và symlink trỏ ra ngoài), vì nội dung sẽ được đăng lên MR.
 */
export async function readInside(dir: string, rel: string): Promise<string | null> {
  try {
    const root = await realpath(dir);
    const full = path.resolve(root, rel);
    if (!(await lstat(full)).isFile()) return null;
    const real = await realpath(full);
    if (!real.startsWith(root + path.sep) || (await lstat(real)).size > MAX_BYTES) return null;
    return await readFile(real, "utf8");
  } catch {
    return null;
  }
}

/**
 * Thay `evidence` của finding AI bằng code cắt từ file. Bỏ finding trích dẫn thứ không có trong file,
 * hoặc trỏ tới file không tồn tại và cũng không thuộc MR. Finding không gắn file giữ nguyên.
 */
export async function verifyEvidence(dir: string, findings: Finding[], changedPaths: ReadonlySet<string>, anchor: AnalysisApi["anchorEvidence"]): Promise<{ findings: Finding[]; dropped: Finding[] }> {
  const kept: Finding[] = [];
  const dropped: Finding[] = [];
  for (const f of findings) {
    if (!f.file) { kept.push(f); continue; }
    const content = await readInside(dir, f.file);
    if (content === null) {
      // File bị xoá/quá lớn trong MR: không kiểm được, giữ nhưng không đăng đoạn trích chưa xác minh.
      if (changedPaths.has(f.file)) kept.push({ ...f, evidence: undefined });
      else dropped.push(f);
      continue;
    }
    const a = anchor(content, f);
    if (!a.found) { dropped.push(f); continue; }
    kept.push({ ...f, lineStart: a.lineStart ?? undefined, lineEnd: a.lineEnd ?? undefined, evidence: a.snippet ?? undefined });
  }
  return { findings: kept, dropped };
}

/** Như `verifyEvidence` cho mối quan tâm thiết kế: bỏ mục trích code không có thật; mục còn lại chỉ mang `evidence` khi đã khớp file. */
export async function verifyConcerns(dir: string, concerns: DesignConcernDto[], changedPaths: ReadonlySet<string>, anchor: AnalysisApi["anchorEvidence"]): Promise<{ concerns: DesignConcernDto[]; dropped: DesignConcernDto[] }> {
  const kept: DesignConcernDto[] = [];
  const dropped: DesignConcernDto[] = [];
  for (const c of concerns) {
    const base = { area: c.area, severity: c.severity, text: c.text };
    if (!c.file || !c.evidence?.trim()) { kept.push(base); continue; }
    const r = await verifyEvidence(dir, [{ category: "design", severity: "minor", kind: "issue", title: c.text, why: "", file: c.file, evidence: c.evidence, confidence: 1, source: "ai" }], changedPaths, anchor);
    const f = r.findings[0];
    if (!f) dropped.push(c);
    else kept.push(f.evidence ? { ...base, file: c.file, line: f.lineStart ?? null, evidence: f.evidence } : base);
  }
  return { concerns: kept, dropped };
}
