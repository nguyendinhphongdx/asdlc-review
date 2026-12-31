import type { AreaPassDto, ChangeAreaDto, DesignMapDto, DesignReviewDto, Finding, Rubric } from "@mrd/contracts";
import type { Modules } from "../modules.js";
import { verifyConcerns } from "./evidence.js";

type ReviewReq = Parameters<Modules["reviewer"]["review"]>[0];
type Shared = NonNullable<Awaited<ReturnType<Modules["reviewer"]["openShared"]>>>;
type Emit = (level: "info" | "tool" | "ai" | "warn" | "done", message: string) => void;

/** Chạy tối đa `limit` việc cùng lúc, giữ thứ tự kết quả. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]!, i); }
  }));
  return out;
}

/** Ghi chi phí/token của một lần gọi AI theo loại việc (không ném lỗi). */
export type UsageRecorder = (kind: "design_map" | "design" | "area", label: string, usage: { tokens?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } | undefined; provider: string; model: string; costUsd: number | null; durationMs: number }) => void;

export interface AreaFlowInput {
  record?: UsageRecorder;
  /** Người dùng bấm Dừng: không chạy thêm lượt nào và kill lượt đang chạy. */
  signal?: AbortSignal;
  m: Modules;
  emit: Emit;
  provider: string;
  model: string | undefined;
  workdir: string;
  maxBudgetUsd: number | undefined;
  repoId: string;
  baseSha: string;
  headSha: string;
  rubric: Rubric;
  mr: { title: string; description: string };
  areas: ChangeAreaDto[];
  /** Diff đầy đủ tách theo file. */
  byFile: Map<string, string>;
  diffBudget: number;
  /** Phần ReviewRequest dùng chung cho mọi lượt (mr, rubric, harness, notebook, notes, vòng trước…). */
  base: Omit<ReviewReq, "diff" | "omittedFiles" | "focus" | "synthesis" | "staticFindings" | "onActivity">;
  harnessText: string;
  staticFindings: Finding[];
  concurrency?: number;
  /** Mở phiên dùng chung cho các lượt T4 (null = provider không hỗ trợ). Người gọi giữ và `dispose` phiên. */
  openShared?: () => Promise<Shared | null>;
}

export interface AreaFlowResult {
  findings: Finding[];
  passes: AreaPassDto[];
  maps: DesignMapDto[];
  design: DesignReviewDto | null;
  harnessUsed: string[];
  costUsd: number;
  tokens: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } | null;
  /** Finding lượt khu vực nêu về file ngoài khu của mình: chưa kiểm, chuyển cho lượt tổng hợp xác minh. */
  leads: { title: string; why: string; file: string; line: number | null; from: string }[];
  /** File thực sự chưa được soi (quá lớn để nhét vừa một lượt). */
  omitted: string[];
}

/** Đổi tiền tố khi prompt T2 đổi, để không dùng lại mô tả cũ (vd. bản đọc sai bảng mã trên Windows). */
const mapKey = (a: ChangeAreaDto) => `v2:${a.id}`;
const needsMap = (a: ChangeAreaDto) => a.files.some((f) => f.role === "logic") && (a.risk >= 0.2 || a.additions + a.deletions >= 80);
const areaDiff = (a: ChangeAreaDto, byFile: Map<string, string>, max: number) => {
  let out = "";
  for (const f of a.files) { const d = byFile.get(f.path); if (d && out.length + d.length <= max) out += d; }
  return out || "(diff quá lớn để nhúng; mở từng file bằng công cụ)";
};
const sumTokens = (a: AreaFlowResult["tokens"], b: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } | undefined) =>
  !b ? a : { inputTokens: (a?.inputTokens ?? 0) + b.inputTokens, outputTokens: (a?.outputTokens ?? 0) + b.outputTokens, cacheReadTokens: (a?.cacheReadTokens ?? 0) + b.cacheReadTokens, cacheWriteTokens: (a?.cacheWriteTokens ?? 0) + b.cacheWriteTokens };

/**
 * MR lớn: T2 (thiết kế hiện tại, có cache) → T3 (đánh giá thiết kế) → T4 (review từng khu vực, song song).
 * Mỗi lượt lỗi riêng lẻ chỉ ghi cảnh báo và đi tiếp; chỉ khi mọi lượt T4 đều hỏng mới ném lỗi để cả review thất bại rõ ràng.
 */
export async function reviewByAreas(i: AreaFlowInput): Promise<AreaFlowResult> {
  const { m, emit } = i;
  const conc = i.concurrency ?? 3;
  const common = { provider: i.provider, model: i.model, workdir: i.workdir, maxBudgetUsd: i.maxBudgetUsd, language: i.rubric.language, range: { baseSha: i.baseSha, headSha: i.headSha }, ...(i.signal ? { signal: i.signal } : {}) };
  let costUsd = 0;
  let tokens: AreaFlowResult["tokens"] = null;
  const addUsage = (u: { costUsd: number | null; tokens?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } | undefined }) => { costUsd += u.costUsd ?? 0; tokens = sumTokens(tokens, u.tokens); };

  // ── T2: thiết kế hiện tại của các khu vực đáng đọc (cache theo base + khu vực).
  const maps: DesignMapDto[] = [];
  const toMap = i.areas.filter(needsMap).slice(0, 6);
  if (toMap.length) emit("info", `T2 · Đọc thiết kế hiện tại của ${toMap.length}/${i.areas.length} khu vực (khu vực nhỏ, rủi ro thấp bỏ qua)`);
  await pool(toMap, conc, async (a) => {
    i.signal?.throwIfAborted();
    try {
      const hit = await m.reviews.getDesignMap(i.repoId, i.baseSha, mapKey(a));
      if (hit) { maps.push({ area: a.label, text: hit, cached: true }); emit("info", `T2 · ${a.label}: dùng bản đã lưu (cùng base ${i.baseSha.slice(0, 8)})`); return; }
      const r = await m.reviewer.understand({ ...common, mr: i.mr, area: { label: a.label, files: a.files.map((f) => f.path) }, diff: areaDiff(a, i.byFile, 20_000), harnessText: i.harnessText, onActivity: (e) => emit(e.kind, `[${a.label}] ${e.message}`) });
      addUsage(r.usage);
      i.record?.("design_map", a.label, r.usage);
      maps.push({ area: a.label, text: r.text, cached: false });
      await m.reviews.saveDesignMap(i.repoId, i.baseSha, mapKey(a), r.text).catch(() => undefined);
      emit("info", `T2 · ${a.label}: đã mô tả thiết kế hiện tại (${r.text.length} ký tự)`);
    } catch (err) {
      if (i.signal?.aborted) throw err;
      emit("warn", `T2 · ${a.label}: bỏ qua (${String((err as Error)?.message ?? err).slice(0, 320)})`);
    }
  });
  maps.sort((x, y) => i.areas.findIndex((a) => a.label === x.area) - i.areas.findIndex((a) => a.label === y.area));

  // ── T3: đánh giá thiết kế toàn MR.
  let design: DesignReviewDto | null = null;
  i.signal?.throwIfAborted();
  try {
    emit("info", "T3 · Đánh giá thiết kế toàn MR (bản đồ khu vực + thiết kế hiện tại)");
    const r = await m.reviewer.assessDesign({ ...common, mr: i.mr, areas: i.areas, designMaps: maps.map((x) => ({ area: x.area, text: x.text })), digest: m.analysis.digest(i.areas, i.byFile), harnessText: i.harnessText, onActivity: (e) => emit(e.kind, `[thiết kế] ${e.message}`) });
    addUsage(r.usage);
    i.record?.("design", "Toàn MR", r.usage);
    const seen = await verifyConcerns(i.workdir, r.design.concerns, new Set(i.areas.flatMap((a) => a.files.map((f) => f.path))), m.analysis.anchorEvidence);
    if (seen.dropped.length) emit("warn", `T3 · Bỏ ${seen.dropped.length} mối quan tâm vì không tìm thấy dẫn chứng trong code: ${seen.dropped.map((c) => `${clip(c.text, 80)} (${c.file})`).join("; ")}`);
    design = { ...r.design, concerns: seen.concerns };
    emit("info", `T3 · Thiết kế: ${design.verdict}${design.concerns.length ? `, ${design.concerns.length} mối quan tâm` : ""}${design.focus.length ? `, trọng tâm: ${design.focus.join(", ")}` : ""}`);
  } catch (err) {
    if (i.signal?.aborted) throw err;
    emit("warn", `T3 · Bỏ qua đánh giá thiết kế (${String((err as Error)?.message ?? err).slice(0, 320)})`);
  }

  // ── T4: review từng khu vực (mỗi phần diff một lượt), rủi ro cao trước.
  const jobs: { area: ChangeAreaDto; files: string[]; diff: string; index: number; total: number }[] = [];
  const omitted: string[] = [];
  const omittedBy = new Map<string, string[]>();
  for (const a of i.areas) {
    const packed = m.analysis.packDiff(a.files.map((f) => f.path), i.byFile, i.diffBudget);
    packed.chunks.forEach((c, idx) => jobs.push({ area: a, files: c.files, diff: c.diff, index: idx + 1, total: packed.chunks.length }));
    omittedBy.set(a.label, packed.omitted);
    omitted.push(...packed.omitted);
  }
  emit("info", `T4 · Review ${i.areas.length} khu vực thành ${jobs.length} lượt (tối đa ${conc} lượt song song)${omitted.length ? `; ${omitted.length} file quá lớn không nhét vừa một lượt` : ""}`);
  // Từ 2 lượt trở lên thì nạp rubric + harness một lần rồi cho các lượt tách nhánh từ đó; một lượt thì không bõ.
  let reviewer: Pick<Shared, "review"> = m.reviewer;
  if (i.openShared && jobs.length >= 2) {
    i.signal?.throwIfAborted();
    try {
      emit("info", "T4 · Nạp ngữ cảnh chung (rubric + harness) một lần cho mọi lượt");
      const shared = await i.openShared();
      if (shared) {
        addUsage(shared.usage);
        i.record?.("area", "Phiên chung", shared.usage);
        reviewer = shared;
      } else emit("info", "T4 · Provider này không dùng chung phiên: mỗi lượt chạy độc lập");
    } catch (err) {
      if (i.signal?.aborted) throw err;
      emit("warn", `T4 · Không mở được phiên chung, mỗi lượt chạy độc lập (${String((err as Error)?.message ?? err).slice(0, 140)})`);
    }
  }
  const mapOf = new Map(maps.map((x) => [x.area, x.text]));
  const findings: Finding[] = [];
  const leads: AreaFlowResult["leads"] = [];
  const harnessUsed = new Set<string>();
  const perArea = new Map<string, { files: number; findings: number; cost: number }>();
  let failed = 0;
  await pool(jobs, conc, async (job) => {
    i.signal?.throwIfAborted();
    const tag = `${job.area.label}${job.total > 1 ? ` ${job.index}/${job.total}` : ""}`;
    try {
      emit("info", `T4 · Bắt đầu ${tag} (${job.files.length} file)`);
      const concerns = design?.concerns.filter((c) => c.area === job.area.label).map((c) => c.text) ?? [];
      const focusNote = [design?.focus.includes(job.area.label) ? "design review flagged this area for a deep look" : "", ...concerns].filter(Boolean).join("; ");
      const r = await reviewer.review({
        ...i.base, ...(i.signal ? { signal: i.signal } : {}), staticFindings: i.staticFindings.filter((f) => !f.file || job.files.includes(f.file)),
        diff: job.diff, omittedFiles: omittedBy.get(job.area.label) ?? [],
        focus: { label: job.area.label, files: job.files, others: i.areas.filter((a) => a.id !== job.area.id).map((a) => ({ label: a.label, files: a.files.length })), ...(mapOf.get(job.area.label) ? { designMap: mapOf.get(job.area.label)! } : {}), ...(focusNote ? { designFocus: focusNote } : {}), chunk: { index: job.index, total: job.total } },
        onActivity: (e) => emit(e.kind, `[${tag}] ${e.message}`),
      });
      addUsage(r.usage);
      i.record?.("area", tag, r.usage);
      // Chỉ nhận finding thuộc file của lượt này (hoặc không gắn file); phần lạc sang khu vực khác để lượt tổng hợp kiểm lại.
      const mine = r.review.findings.filter((f) => !f.file || job.files.includes(f.file)).map((f): Finding => ({ ...f, source: "ai" }));
      findings.push(...mine);
      const away = r.review.findings.filter((f) => f.kind !== "praise" && f.file && !job.files.includes(f.file));
      leads.push(...away.map((f) => ({ title: f.title, why: f.why, file: f.file!, line: f.lineStart ?? null, from: tag })));
      if (away.length) emit("info", `T4 · ${tag}: ${away.length} finding về file ngoài khu vực, chuyển cho lượt tổng hợp kiểm lại: ${away.map((f) => `${f.title} (${f.file})`).join("; ")}`);
      for (const h of r.review.harnessUsed) harnessUsed.add(h);
      const s = perArea.get(job.area.label) ?? { files: 0, findings: 0, cost: 0 };
      perArea.set(job.area.label, { files: s.files + job.files.length, findings: s.findings + mine.length, cost: s.cost + (r.usage.costUsd ?? 0) });
      emit("info", `T4 · Xong ${tag}: ${mine.length} finding${r.usage.costUsd != null ? `, $${r.usage.costUsd.toFixed(2)}` : ""}`);
    } catch (err) {
      if (i.signal?.aborted) throw err;
      failed++;
      emit("warn", `T4 · ${tag} lỗi: ${String((err as Error)?.message ?? err).slice(0, 320)}`);
      omitted.push(...job.files);
    }
  });
  if (jobs.length && failed === jobs.length) throw new Error("Mọi lượt review theo khu vực đều lỗi (xem nhật ký ở trên).");

  const passes: AreaPassDto[] = i.areas.map((a) => { const s = perArea.get(a.label); return { area: a.label, files: s?.files ?? 0, findings: s?.findings ?? 0, costUsd: s ? Number(s.cost.toFixed(4)) : null, omitted: omittedBy.get(a.label) ?? [] }; });
  return { findings: dedupe(findings), leads: leads.slice(0, 15), passes, maps, design, harnessUsed: [...harnessUsed], costUsd, tokens, omitted: [...new Set(omitted)] };
}

const dedupe = (fs: Finding[]) => {
  const seen = new Set<string>();
  return fs.filter((f) => { const k = `${f.file}|${f.lineStart}|${f.title.toLowerCase()}`; if (seen.has(k)) return false; seen.add(k); return true; });
};

/** Định danh trong văn bản (camelCase/snake_case, ≥ 5 ký tự): tín hiệu mạnh nhất cho "cùng một chỗ trong code". */
const identsOf = (text: string) => new Set((text.match(/[A-Za-z_][A-Za-z0-9_]{4,}/g) ?? []).filter((w) => /[a-z][A-Z]|_|\d/.test(w) || /^[A-Z][a-z]+[A-Z]/.test(w)));
const wordsOf = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}_]{5,}/gu) ?? []));
const shared = <T,>(a: Set<T>, b: Set<T>) => [...a].filter((x) => b.has(x)).length;

/** Mối quan tâm thiết kế đã được một finding ở dòng code nói tới (cùng ≥ 2 định danh, hoặc 1 định danh + ≥ 4 từ chung). */
export function overlapsFinding(text: string, f: Finding): boolean {
  const other = `${f.title} ${f.why} ${f.evidence ?? ""} ${f.file ?? ""}`;
  const ids = shared(identsOf(text), identsOf(other));
  return ids >= 2 || (ids >= 1 && shared(wordsOf(text), wordsOf(other)) >= 4);
}

/** Cắt ở ranh giới từ, thêm … khi bị cắt. */
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);

/**
 * Mối quan tâm cấp thiết kế (major/minor) của T3 thành finding để tính vào điểm; `info` chỉ hiện ở báo cáo. Tối đa 5.
 * Mục chưa có dẫn chứng trong code (`verifyConcerns`) chỉ là câu hỏi cho tác giả, không trừ điểm.
 * Mối quan tâm mà finding ở dòng code (`others`) đã nói tới thì bỏ: nếu không cùng một lỗi bị trừ điểm và hiện hai lần.
 */
export function designFindings(design: DesignReviewDto | null, rubric: Rubric, others: Finding[] = []): Finding[] {
  if (!design) return [];
  const cat = rubric.categories.find((c) => /design|architect|kiến trúc|thiết kế/i.test(`${c.id} ${c.name}`)) ?? rubric.categories[0];
  if (!cat) return [];
  return design.concerns
    .filter((c) => c.severity !== "info" && !others.some((f) => f.kind === "issue" && overlapsFinding(c.text, f)))
    .slice(0, 5)
    .map((c): Finding => {
      const [first = "", ...rest] = c.text.split(/(?<=[.!?。])\s+/);
      const fits = first.length <= 110;
      const proven = Boolean(c.file && c.evidence);
      return {
        category: cat.id, ruleId: null, severity: c.severity === "major" ? "major" : "minor", kind: proven ? "issue" : "question",
        title: `Thiết kế${c.area ? ` (${c.area})` : ""}: ${clip(first, 110)}`,
        // Tiêu đề đã gồm trọn câu đầu thì "vì sao" chỉ giữ phần còn lại, tránh lặp cả đoạn.
        ...(proven ? { file: c.file, lineStart: c.line, evidence: c.evidence } : { file: null, question: c.text }), why: fits ? rest.join(" ") : c.text, confidence: 0.7, source: "ai",
      };
    });
}
