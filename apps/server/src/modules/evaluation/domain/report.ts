import { z } from "zod";
import type { JudgedAttempt, Metrics, Ratio } from "./metrics.js";

export interface EvaluationMeta {
  createdAt: string;
  provider: string;
  /** "" = model mặc định của provider. */
  model: string;
  framework: string;
  repeat: number;
  datasetDigest: string;
  cases: number;
}
export interface EvaluationReport { meta: EvaluationMeta; metrics: Metrics; attempts: JudgedAttempt[] }

const RatioSchema = z.number().nullable();
/** Phần baseline được lưu vào git: chỉ số, không kèm finding. */
export const BaselineSchema = z.object({
  meta: z.object({ createdAt: z.string(), provider: z.string(), model: z.string(), framework: z.string(), repeat: z.number(), datasetDigest: z.string(), cases: z.number() }),
  metrics: z.object({ recall: RatioSchema, designRecall: RatioSchema, codeRecall: RatioSchema, precision: RatioSchema, severityAccuracy: RatioSchema, trapsPerAttempt: RatioSchema, scoreInRange: RatioSchema, laneCoverage: RatioSchema.default(null), costUsd: RatioSchema }),
});
export type Baseline = z.infer<typeof BaselineSchema>;

export interface Comparison { ok: boolean; problems: string[] }

/** Dao động được chấp nhận giữa hai lần đo (LLM không tất định). */
const TOLERANCE = 0.05;
const GATES: { key: "recall" | "designRecall" | "codeRecall" | "precision" | "severityAccuracy" | "trapsPerAttempt" | "scoreInRange" | "laneCoverage"; label: string; better: "higher" | "lower" }[] = [
  { key: "recall", label: "Recall", better: "higher" },
  { key: "designRecall", label: "Recall lỗi thiết kế", better: "higher" },
  { key: "codeRecall", label: "Recall lỗi code", better: "higher" },
  { key: "precision", label: "Precision", better: "higher" },
  { key: "severityAccuracy", label: "Xếp đúng mức độ", better: "higher" },
  { key: "trapsPerAttempt", label: "Số bẫy mắc mỗi lần", better: "lower" },
  { key: "scoreInRange", label: "Điểm trong khoảng", better: "higher" },
  { key: "laneCoverage", label: "Nhận đúng MR thường quy", better: "higher" },
];

/** Lý do không chấp nhận kết quả này, chưa cần so với mốc nào. */
export function incompleteReasons(m: Metrics): string[] {
  return [
    ...(m.attempts.succeeded ? [] : ["Không có lần chạy nào thành công"]),
    ...(m.attempts.failed ? [`${m.attempts.failed} lần chạy bị lỗi`] : []),
    ...(m.attempts.skipped ? [`${m.attempts.skipped} lần chạy bị bỏ vì hết ngân sách`] : []),
    // Không có dung sai: một MR lọt là một lần tự merge sai.
    ...(m.leaks ? [`${m.leaks} MR không được phép tự merge mà lại lọt`] : []),
  ];
}

export function compare(current: EvaluationReport, baseline: Baseline): Comparison {
  const problems = incompleteReasons(current.metrics);
  if (current.meta.datasetDigest !== baseline.meta.datasetDigest) problems.push("Bộ case khác với lúc lưu baseline: hãy đo lại baseline");
  if (problems.length) return { ok: false, problems };
  for (const g of GATES) {
    const now = current.metrics[g.key], was = baseline.metrics[g.key];
    if (now === null || was === null) continue;
    const worse = g.better === "higher" ? was - now : now - was;
    if (worse > TOLERANCE + 1e-9) problems.push(`${g.label} kém đi: ${was.toFixed(2)} → ${now.toFixed(2)}`);
  }
  return { ok: !problems.length, problems };
}

export const toBaseline = (r: EvaluationReport): Baseline => BaselineSchema.parse(r);

const pct = (v: Ratio) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const num = (v: number | null, digits = 2) => (v === null ? "–" : v.toFixed(digits));
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

function caseRow(a: JudgedAttempt): string {
  const name = `${a.caseId}${a.attempt > 1 ? ` #${a.attempt}` : ""}`;
  if (a.status !== "succeeded" || !a.judgement) return `| ${name} | ${a.status === "failed" ? "lỗi" : "bỏ qua"} | – | – | – | – |`;
  const { defects, ai } = a.judgement;
  const found = defects.filter((d) => d.status === "found").length;
  return `| ${name} | ${a.score}${a.scoreOk ? "" : " ⚠️"} | ${defects.length ? `${found}/${defects.length}` : "–"} | ${ai.traps.length} | ${ai.unlabelled.length} | ${num(a.costUsd)} |`;
}

/** Báo cáo cho người đọc: chỉ số, từng case, rồi những gì cần xem lại bằng mắt. */
export function renderReport(r: EvaluationReport, comparison?: Comparison): string {
  const m = r.metrics;
  const review = r.attempts.flatMap((a) => {
    const name = `${a.caseId}${a.attempt > 1 ? ` #${a.attempt}` : ""}`;
    if (a.status !== "succeeded") return [`- **${name}**: ${cell(a.error).slice(0, 300)}`];
    const j = a.judgement;
    if (!j) return [];
    return [
      ...(a.leaked ? [`- **${name}** LỌT: không được tự merge nhưng luật phân luồng cho qua`] : []),
      ...(a.laneOk === false ? [`- **${name}** thường quy nhưng bị xếp cần người`] : []),
      ...j.defects.filter((d) => d.status !== "found").map((d) => `- **${name}** ${d.status === "asked" ? "chỉ hỏi" : "bỏ sót"}: ${d.title} (${d.level})`),
      ...j.defects.filter((d) => d.severityOk === false).map((d) => `- **${name}** xếp nhẹ hơn mức cần: ${d.title}`),
      ...j.ai.traps.map((t) => `- **${name}** mắc bẫy \`${t.id}\`: ${cell(t.title)}`),
      ...j.ai.unlabelled.map((f) => `- **${name}** chưa gán nhãn: ${cell(f.title)} (${f.file ?? "cả MR"}${f.line ? `:${f.line}` : ""}, ${f.severity})`),
    ];
  });
  return [
    `# Golden set: ${r.meta.provider}${r.meta.model ? ` / ${r.meta.model}` : ""}`, "",
    `${r.meta.createdAt} · ${r.meta.cases} case × ${r.meta.repeat} · framework ${r.meta.framework} · bộ dữ liệu \`${r.meta.datasetDigest}\``, "",
    "| Chỉ số | Giá trị |", "|---|---|",
    `| Recall (thiết kế / code) | ${pct(m.recall)} (${pct(m.designRecall)} / ${pct(m.codeRecall)}) |`,
    `| Chỉ nêu thành câu hỏi | ${pct(m.askedRate)} |`,
    `| Precision (chặn dưới) | ${pct(m.precision)} |`,
    `| Xếp đúng mức độ | ${pct(m.severityAccuracy)} |`,
    `| Bẫy mắc / chưa gán nhãn, mỗi lần chạy | ${num(m.trapsPerAttempt)} / ${num(m.unlabelledPerAttempt)} |`,
    `| Điểm trong khoảng mong đợi | ${pct(m.scoreInRange)} |`,
    `| MR lọt vào luồng tự merge | ${m.leaks} |`,
    `| Nhận đúng MR thường quy | ${pct(m.laneCoverage)} |`,
    `| Chênh điểm khi chạy lại | ${num(m.scoreSpread, 1)} |`,
    `| Chi phí tổng (USD) | ${num(m.costUsd)} |`,
    `| Token vào / ra / đọc cache | ${m.tokens.input} / ${m.tokens.output} / ${m.tokens.cacheRead} |`,
    `| Thời gian trung bình | ${m.avgDurationMs === null ? "–" : `${(m.avgDurationMs / 1000).toFixed(1)}s`} |`,
    `| Lần chạy thành công / lỗi / bỏ qua | ${m.attempts.succeeded} / ${m.attempts.failed} / ${m.attempts.skipped} |`, "",
    ...(comparison ? ["## So với baseline", "", ...(comparison.ok ? ["Không chỉ số nào kém đi quá mức cho phép."] : comparison.problems.map((p) => `- ${p}`)), ""] : []),
    "## Từng case", "", "| Case | Điểm | Lỗi tìm được | Bẫy | Chưa gán nhãn | USD |", "|---|---|---|---|---|---|", ...r.attempts.map(caseRow), "",
    "## Cần xem lại", "", ...(review.length ? review : ["Không có."]), "",
  ].join("\n");
}
