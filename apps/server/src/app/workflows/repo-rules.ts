import type { Finding, RepoRuleFileDto, RuleCheck, RuleCheckDto } from "@mrd/contracts";
import { appliesTo, contentHash, toRules, type Harness, type RepoRule, type RuleFile } from "../../modules/harness/index.js";
import type { ExtractedRule, ProviderId, ReviewHarnessFile, ReviewUsage } from "../../modules/reviewer/index.js";
import type { Modules } from "../modules.js";

const MAX_FILE = 40_000, MAX_TOTAL = 200_000, BATCH = 60_000, MAX_APPLIED = 60;

export type AppliedRule = RepoRule & { id: string; source: string };

/** File đáng rút luật: file hướng dẫn và tài liệu mà chúng dẫn tới, đủ ngắn để rút trọn. */
function ruleSources(harness: Harness) {
  const linked = new Set(harness.load.filter((l) => l.via).map((l) => l.path));
  let used = 0;
  return harness.files.filter((f) => (f.kind === "instructions" || (f.kind === "docs" && linked.has(f.path))) && !f.truncated && f.content.length <= MAX_FILE && (used += f.content.length) <= MAX_TOTAL);
}

/**
 * Lấy luật của repo cho lượt review: phiên bản file nào đã rút thì dùng lại, còn lại rút bằng AI rồi lưu.
 * Trả luật áp dụng cho file thay đổi và danh sách file harness (đánh dấu file đã đủ luật). Lỗi thì review như không có index.
 */
export async function prepareRules(i: {
  m: Pick<Modules, "harness" | "reviewer">; enabled?: boolean; repoId: string; harness: Harness; changed: string[];
  ai: { provider: ProviderId; model?: string | undefined; workdir: string; maxBudgetUsd?: number | undefined; signal?: AbortSignal | undefined };
  record: (usage: ReviewUsage) => void; emit: (level: "info" | "warn", message: string) => void;
}): Promise<{ rules: AppliedRule[]; files: ReviewHarnessFile[] }> {
  const files: ReviewHarnessFile[] = i.harness.files;
  try {
    if (i.enabled === false) return { rules: [], files };
    const sources = ruleSources(i.harness).map((f) => ({ path: f.path, content: f.content, hash: contentHash(f.content) }));
    if (!sources.length) return { rules: [], files };
    const known: RuleFile[] = await i.m.harness.rules.cached(i.repoId, sources);
    const missing = sources.filter((s) => !known.some((k) => k.path === s.path && k.hash === s.hash));
    const batches: (typeof sources)[] = [];
    for (const f of missing) {
      const last = batches.at(-1);
      if (last && last.reduce((n, x) => n + x.content.length, 0) + f.content.length <= BATCH) last.push(f);
      else batches.push([f]);
    }
    for (const batch of batches) {
      i.emit("info", `Rút luật từ ${batch.length} file hướng dẫn mới hoặc vừa đổi`);
      const { provider, model, workdir, maxBudgetUsd, signal } = i.ai;
      const r = await i.m.reviewer.extractRules({ provider, workdir, ...(model ? { model } : {}), ...(maxBudgetUsd != null ? { maxBudgetUsd } : {}), ...(signal ? { signal } : {}), files: batch });
      i.record(r.usage);
      for (const f of batch) {
        const entry = { path: f.path, hash: f.hash, rules: toRules(f.path, r.rules.filter((x: ExtractedRule) => x.file === f.path)) };
        await i.m.harness.rules.save(i.repoId, entry);
        known.push(entry);
      }
    }
    const off = await i.m.harness.rules.disabled(i.repoId);
    const all = known.flatMap((k) => k.rules.filter((r) => !off.has(r.key) && appliesTo(r, i.changed)).map((r) => ({ ...r, id: `repo:${r.key}`, source: r.line ? `${k.path}:${r.line}` : k.path, path: k.path })));
    const rules = [...new Map(all.sort((a, b) => Number(a.level === "should") - Number(b.level === "should")).map((r) => [r.key, r])).values()].slice(0, MAX_APPLIED);
    const sent = new Set(rules.map((r) => r.key));
    // Chỉ bỏ bản nguyên văn khi mọi luật áp dụng của file đã nằm trong danh sách gửi đi.
    const covered = new Set(known.filter((k) => k.rules.length && all.filter((r) => r.path === k.path).every((r) => sent.has(r.key))).map((k) => k.path));
    if (rules.length) i.emit("info", `Kiểm ${rules.length} luật của repo áp dụng cho file thay đổi`);
    return { rules, files: files.map((f) => (covered.has(f.path) ? { ...f, indexed: true } : f)) };
  } catch (err) {
    if (i.ai.signal?.aborted) throw err;
    i.emit("warn", `Không lập được danh sách luật của repo, review tiếp bằng file gốc (${String((err as Error)?.message ?? err).slice(0, 160)})`);
    return { rules: [], files };
  }
}

/** Mỗi luật một dòng checklist; có finding thì chắc chắn là "fail", AI không nhắc tới thì "unchecked". */
export function repoRuleChecks(rules: AppliedRule[], aiChecks: RuleCheck[], findings: Finding[]): RuleCheckDto[] {
  return rules.map((r) => {
    const hits = findings.filter((f) => f.ruleId === r.id && f.kind === "issue");
    const ai = aiChecks.find((c) => c.ruleId === r.id);
    const base = { ruleId: r.id, category: "repo", categoryName: "Luật của repo", title: `${r.text} (${r.source})`, severity: r.level === "must" ? ("major" as const) : ("minor" as const) };
    if (hits.length) return { ...base, status: "fail" as const, note: hits[0]!.title };
    if (ai?.status === "fail" && findings.some((f) => f.ruleId === r.id && f.kind === "question")) return { ...base, status: "unchecked" as const, note: ai.note };
    if (ai) return { ...base, status: ai.status === "fail" ? ("pass" as const) : ai.status, note: ai.note };
    return { ...base, status: "unchecked" as const, note: "AI không báo cáo luật này" };
  });
}

/** Luật hiện có của repo để người xem và tắt/bật. */
export async function listRepoRules(m: Pick<Modules, "harness">, repoId: string): Promise<RepoRuleFileDto[]> {
  const off = await m.harness.rules.disabled(repoId);
  return (await m.harness.rules.latest(repoId)).filter((f) => f.rules.length).map((f) => ({ path: f.path, rules: f.rules.map((r) => ({ ...r, enabled: !off.has(r.key) })) }));
}
