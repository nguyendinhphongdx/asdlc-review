import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { SeveritySchema, type FindingKind } from "@mrd/contracts";
import { loadConfig } from "../../kernel/config.js";
import { ModuleError } from "../../kernel/errors.js";
import type { Logger } from "../../kernel/logger.js";
import type { Attempt, EvaluationApi, EvaluationReport, GoldenCase, ObservedFinding, TokenTotals } from "../../modules/evaluation/index.js";
import type { ReviewerApi } from "../../modules/reviewer/index.js";
import type { RunDetail } from "../../modules/reviews/index.js";
import type { ScmApi } from "../../modules/scm/index.js";
import { buildContainer, type Container } from "../container.js";
import { pushSchema } from "../push-schema.js";
import { createOfflineScm } from "./offline-scm.js";

export interface GoldenOptions {
  env: NodeJS.ProcessEnv;
  provider?: string;
  model?: string;
  only?: string[];
  repeat: number;
  concurrency: number;
  /** Trần chi phí mỗi lần gọi AI (USD); 0 = không giới hạn. */
  maxCallUsd: number;
  /** Đạt mức này thì không chạy thêm case nào (USD); 0 = không giới hạn. Các lần đang chạy vẫn chạy nốt. */
  maxTotalUsd: number;
  /** Thay reviewer thật (chỉ phân tích tĩnh, hoặc bản giả trong test). */
  reviewer?: ReviewerApi;
  log: Logger;
  onAttempt?: (a: Attempt, done: number, total: number) => void;
}

const KINDS: readonly string[] = ["issue", "question", "praise"] satisfies FindingKind[];

const observe = (run: RunDetail): ObservedFinding[] =>
  run.findings.map((f) => {
    if (!KINDS.includes(f.kind)) throw new ModuleError("app", "internal", `Loại finding lạ: ${f.kind}`);
    return {
      source: f.source, kind: f.kind as FindingKind, severity: SeveritySchema.parse(f.severity), ruleId: f.ruleId ?? null, title: f.title,
      file: f.file ?? null, line: f.lineStart ?? null, why: f.why, question: f.question ?? null, suggestion: f.suggestion ?? null,
    };
  });

/** Mọi lần gọi AI của run, gồm cả rút luật (không nằm trong chi phí của run). */
async function usageOf(c: Container, runId: string): Promise<{ costUsd: number | null; tokens: TokenTotals }> {
  const rows = await c.modules.reviews.usageOfRun(runId);
  const total = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + pick(r), 0);
  const priced = rows.flatMap((r) => (r.costUsd === null ? [] : [r.costUsd]));
  return {
    costUsd: priced.length ? priced.reduce((a, b) => a + b, 0) : null,
    tokens: { input: total((r) => r.inputTokens), output: total((r) => r.outputTokens), cacheRead: total((r) => r.cacheReadTokens), cacheWrite: total((r) => r.cacheWriteTokens) },
  };
}

/** Chạy `workers` việc song song, giữ thứ tự kết quả. */
async function pool<T, R>(items: readonly T[], workers: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(workers, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]!, i); }
  }));
  return out;
}

/** Tên trung tính: nằm trong prompt nên không được gợi ý nội dung case. */
const PROJECT = "team/project";

/** Chạy golden set qua đúng workflow review của app, trong DB và thư mục tạm, không chạm nền tảng git. */
export async function runGolden(evaluation: EvaluationApi, o: GoldenOptions): Promise<EvaluationReport> {
  const dataset = await evaluation.load(o.only);
  const tmp = await mkdtemp(path.join(tmpdir(), "mrd-"));
  const configIn = (dir: string) => loadConfig({
    ...o.env, DATA_DIR: path.join(dir, "data"), DATABASE_URL: `file:${path.join(dir, "app.db")}`, REDIS_URL: "memory", KEEP_WORKTREES: "",
    CLAUDE_MAX_BUDGET_USD: String(o.maxCallUsd), ...(o.provider ? { REVIEW_PROVIDER: o.provider } : {}),
  });
  const withApp = async <T>(dir: string, scm: ScmApi, fn: (c: Container) => Promise<T>): Promise<T> => {
    const c = buildContainer(configIn(dir), o.log, { scm, ...(o.reviewer ? { reviewer: o.reviewer } : {}) });
    try { return await fn(c); } finally { await c.stop(); }
  };
  let spent = 0, done = 0;

  /** Mỗi lượt có app, DB và repo riêng: không thừa hưởng vòng review trước, cache hay khoá DB của lượt khác. */
  const attemptOne = async (gc: GoldenCase, attempt: number, index: number): Promise<Attempt> => {
    const id = { caseId: gc.id, attempt };
    if (o.maxTotalUsd > 0 && spent >= o.maxTotalUsd) return { ...id, status: "skipped", error: `Đã dùng $${spent.toFixed(2)}, chạm trần $${o.maxTotalUsd}` };
    const started = Date.now();
    let costUsd: number | null = null;
    try {
      const dir = path.join(tmp, String(index + 1));
      await mkdir(dir);
      await copyFile(path.join(tmp, "app.db"), path.join(dir, "app.db"));
      const { scm, register } = createOfflineScm();
      const ref = register(PROJECT, gc, await evaluation.materialize(gc, path.join(dir, "origin")));
      return await withApp(dir, scm, async (c): Promise<Attempt> => {
        const { reviews, settings } = c.modules;
        if (o.model) await settings.update({ providerModels: { [await settings.get("reviewProvider")]: o.model } });
        const failure = await c.workflows.reviewMergeRequest({ ...ref, trigger: "manual", force: true }).then(() => null, (err: unknown) => err);
        const last = (await reviews.listRuns({ limit: 1 })).items[0];
        if (!last) throw failure ?? new Error("Workflow không tạo lượt review nào");
        const run = await reviews.getRun(last.id);
        const usage = await usageOf(c, run.id);
        costUsd = usage.costUsd;
        spent += costUsd ?? 0;
        if (run.status !== "succeeded" || run.score === null || !run.routing) throw failure ?? new Error(run.error ?? `Lượt review kết thúc ở trạng thái ${run.status}`);
        return { ...id, status: "succeeded", score: run.score, routing: { eligible: run.routing.eligible, pass: run.routing.outcome === "pass" }, findings: observe(run), split: run.areaReport?.split ?? false, ...usage, durationMs: Date.now() - started };
      });
    } catch (err) {
      return { ...id, status: "failed", error: String(err instanceof Error ? err.message : err).slice(0, 600), costUsd, durationMs: Date.now() - started };
    }
  };

  /** Provider, model và framework thực tế sẽ dùng; provider chưa sẵn sàng thì dừng trước khi chạy case nào. */
  const inspect = async ({ modules }: Container) => {
    const provider = await modules.settings.get("reviewProvider");
    const { rubric } = await modules.framework.resolve({ frameworkId: await modules.settings.get("defaultFramework"), repoConfigYaml: null });
    const framework = `${rubric.id}@${rubric.version}`;
    if (o.reviewer) return { provider: "static-only", model: "", framework };
    const p = (await modules.reviewer.providers()).find((x) => x.id === provider);
    if (!p?.available) throw new ModuleError("app", "not_configured", `Provider "${provider}" chưa sẵn sàng (chưa cài CLI hoặc thiếu API key)`);
    return { provider, model: o.model ?? p.defaultModel, framework };
  };

  try {
    await pushSchema(configIn(tmp).databaseUrl);
    const used = await withApp(tmp, createOfflineScm().scm, inspect);
    const jobs = dataset.cases.flatMap((gc) => Array.from({ length: o.repeat }, (_, i) => ({ gc, attempt: i + 1 })));
    const attempts = await pool(jobs, o.concurrency, async ({ gc, attempt }, i) => {
      const a = await attemptOne(gc, attempt, i);
      o.onAttempt?.(a, ++done, jobs.length);
      return a;
    });
    return evaluation.evaluate({ dataset, attempts, meta: { ...used, createdAt: new Date().toISOString(), repeat: o.repeat } });
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
