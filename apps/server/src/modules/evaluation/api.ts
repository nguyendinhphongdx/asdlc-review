import type { GitSource, GoldenCase, GoldenDataset } from "./domain/case.js";
import { aggregate, judgeAttempt, type Attempt } from "./domain/metrics.js";
import { BaselineSchema, compare, incompleteReasons, renderReport, toBaseline, type Baseline, type Comparison, type EvaluationMeta, type EvaluationReport } from "./domain/report.js";
import { materialize } from "./infra/case-repo.js";
import { loadDataset } from "./infra/case-store.js";

export interface EvaluationDeps {
  /** Thư mục chứa các case, mỗi case một thư mục con. */
  goldenDir: string;
}

export interface EvaluationApi {
  /** Nạp và kiểm các case (lọc theo id nếu có). Ném `invalid_input` khi có nhãn hỏng. */
  load(only?: readonly string[]): Promise<GoldenDataset>;
  /** Dựng repo git của case, trả toạ độ để review như một MR thật. */
  materialize(c: GoldenCase, dir: string): Promise<GitSource>;
  /** Chấm các lần chạy theo nhãn. */
  evaluate(input: { dataset: GoldenDataset; attempts: readonly Attempt[]; meta: Omit<EvaluationMeta, "datasetDigest" | "cases"> }): EvaluationReport;
  /** So với mốc đã lưu; chỉ số nào kém đi quá mức cho phép thì `ok: false`. */
  compare(report: EvaluationReport, baseline: Baseline): Comparison;
  /** Lý do không chấp nhận kết quả (lượt lỗi, thiếu, có MR lọt luồng tự merge); rỗng = dùng làm mốc được. */
  incompleteReasons(report: EvaluationReport): string[];
  toBaseline(report: EvaluationReport): Baseline;
  parseBaseline(raw: unknown): Baseline;
  render(report: EvaluationReport, comparison?: Comparison): string;
}

export function createEvaluationModule(deps: EvaluationDeps): EvaluationApi {
  return {
    load: (only) => loadDataset(deps.goldenDir, only),
    materialize,
    evaluate({ dataset, attempts, meta }) {
      const byId = new Map(dataset.cases.map((c) => [c.id, c]));
      const judged = attempts.flatMap((a) => {
        const c = byId.get(a.caseId);
        return c ? [judgeAttempt(c, a)] : [];
      });
      return { meta: { ...meta, datasetDigest: dataset.digest, cases: dataset.cases.length }, metrics: aggregate(judged), attempts: judged };
    },
    compare,
    incompleteReasons: (r) => incompleteReasons(r.metrics),
    toBaseline,
    parseBaseline: (raw) => BaselineSchema.parse(raw),
    render: renderReport,
  };
}
