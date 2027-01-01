import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { ROOT_DIR } from "../../kernel/config.js";
import { createLogger } from "../../kernel/logger.js";
import { createEvaluationModule } from "../../modules/evaluation/index.js";
import { runGolden } from "./run-golden.js";
import { createStaticReviewer } from "./static-reviewer.js";

const EVALS_DIR = path.join(ROOT_DIR, "evals");
const USAGE = `Đo chất lượng review trên golden set (docs/EVALS.md)

pnpm eval:golden [tuỳ chọn]
  --validate             chỉ kiểm nhãn của các case, không chạy review
  --static-only          chạy pipeline không gọi AI (miễn phí)
  --provider <id>        provider AI, mặc định theo REVIEW_PROVIDER
  --model <tên>          model, mặc định theo provider
  --case <id>            chỉ chạy case này (lặp lại được)
  --repeat <n>           số lần chạy mỗi case, mặc định 1
  --concurrency <n>      số case chạy song song, mặc định 2
  --max-call-usd <n>     trần chi phí mỗi lần gọi AI (chỉ Claude CLI)
  --max-total-usd <n>    dừng chạy case mới khi tổng chi phí chạm mức này
  --check                so với baseline, kém đi thì thoát mã 1
  --save-baseline        lưu kết quả làm baseline
  --baseline <file>      mặc định evals/baseline.json
  --out <thư mục>        nơi ghi báo cáo, mặc định evals/results`;

class UsageError extends Error {}

function parse(argv: string[]) {
  const { values: v } = parseArgs({
    args: argv, strict: true,
    options: {
      help: { type: "boolean", short: "h" }, validate: { type: "boolean" }, "static-only": { type: "boolean" }, check: { type: "boolean" }, "save-baseline": { type: "boolean" },
      provider: { type: "string" }, model: { type: "string" }, case: { type: "string", multiple: true }, baseline: { type: "string" }, out: { type: "string" },
      repeat: { type: "string", default: "1" }, concurrency: { type: "string", default: "2" }, "max-call-usd": { type: "string", default: "0" }, "max-total-usd": { type: "string", default: "0" },
    },
  });
  const count = (name: "repeat" | "concurrency") => {
    const n = Number(v[name]);
    if (!Number.isInteger(n) || n < 1) throw new UsageError(`--${name} phải là số nguyên ≥ 1`);
    return n;
  };
  const usd = (name: "max-call-usd" | "max-total-usd") => {
    const n = Number(v[name]);
    if (!Number.isFinite(n) || n < 0) throw new UsageError(`--${name} phải là số ≥ 0`);
    return n;
  };
  if (v["static-only"] && (v.provider || v.model)) throw new UsageError("--static-only không dùng cùng --provider/--model");
  if (v["static-only"] && (v.check || v["save-baseline"])) throw new UsageError("--static-only không dùng làm baseline: nó không đo AI");
  if (v.case && v["save-baseline"]) throw new UsageError("Baseline phải đo trên toàn bộ case, bỏ --case");
  const at = (p: string | undefined, fallback: string) => (p ? path.resolve(process.env.INIT_CWD ?? process.cwd(), p) : path.join(EVALS_DIR, fallback));
  return {
    ...v, repeat: count("repeat"), concurrency: count("concurrency"), maxCallUsd: usd("max-call-usd"), maxTotalUsd: usd("max-total-usd"),
    baselineFile: at(v.baseline, "baseline.json"), outDir: at(v.out, "results"),
  };
}

/** Trả mã thoát: 0 đạt, 1 có lần chạy lỗi hoặc kém hơn baseline, 2 gọi sai. */
export async function goldenCli(argv: string[], env: NodeJS.ProcessEnv): Promise<number> {
  let o: ReturnType<typeof parse>;
  try {
    o = parse(argv);
  } catch (err) {
    console.error(`${(err as Error).message}\n\n${USAGE}`);
    return 2;
  }
  if (o.help) { console.log(USAGE); return 0; }

  const evaluation = createEvaluationModule({ goldenDir: path.join(EVALS_DIR, "golden") });
  if (o.validate) {
    const d = await evaluation.load(o.case);
    console.log(`${d.cases.length} case hợp lệ, ${d.cases.reduce((n, c) => n + c.expected.length, 0)} lỗi đã gán nhãn, bộ dữ liệu ${d.digest}`);
    return 0;
  }
  // Đọc trước khi chạy: thiếu hay hỏng baseline thì báo ngay, không để tốn tiền rồi mới lỗi.
  const baseline = o.check ? evaluation.parseBaseline(JSON.parse(await readFile(o.baselineFile, "utf8"))) : undefined;
  const report = await runGolden(evaluation, {
    env, only: o.case, repeat: o.repeat, concurrency: o.concurrency, maxCallUsd: o.maxCallUsd, maxTotalUsd: o.maxTotalUsd, log: createLogger("eval", "error"),
    ...(o.provider ? { provider: o.provider } : {}), ...(o.model ? { model: o.model } : {}), ...(o["static-only"] ? { reviewer: createStaticReviewer() } : {}),
    onAttempt: (a, done, total) => console.error(`[${done}/${total}] ${a.caseId} #${a.attempt}: ${a.status === "succeeded" ? `${a.score} điểm, ${(a.durationMs / 1000).toFixed(0)}s` : a.error}`),
  });
  const comparison = baseline && evaluation.compare(report, baseline);
  const markdown = evaluation.render(report, comparison);
  await mkdir(o.outDir, { recursive: true });
  const base = path.join(o.outDir, `${report.meta.createdAt.replace(/[:.]/g, "-")}-${report.meta.provider}`);
  await Promise.all([writeFile(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`), writeFile(`${base}.md`, markdown)]);
  console.log(`${markdown}\nĐã ghi ${base}.md và .json`);

  const incomplete = evaluation.incompleteReasons(report);
  if (incomplete.length) console.error(`Không đạt: ${incomplete.join("; ")}`);
  if (o["save-baseline"]) {
    if (incomplete.length) { console.error(`Không lưu baseline: ${incomplete.join("; ")}`); return 1; }
    await writeFile(o.baselineFile, `${JSON.stringify(evaluation.toBaseline(report), null, 2)}\n`);
    console.log(`Đã lưu baseline vào ${o.baselineFile}`);
  }
  return incomplete.length || comparison?.ok === false ? 1 : 0;
}
