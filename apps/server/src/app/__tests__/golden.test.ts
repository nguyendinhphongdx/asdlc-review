import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { Finding } from "@mrd/contracts";
import { parse } from "yaml";
import { z } from "zod";
import { ROOT_DIR } from "../../kernel/config.js";
import { silentLogger } from "../../kernel/logger.js";
import { createEvaluationModule } from "../../modules/evaluation/index.js";
import { runGolden, type GoldenOptions } from "../evaluation/run-golden.js";
import { createStaticReviewer } from "../evaluation/static-reviewer.js";

const evaluation = createEvaluationModule({ goldenDir: path.join(ROOT_DIR, "evals/golden") });
const FrameworkIds = z.object({ categories: z.array(z.object({ criteria: z.array(z.object({ id: z.string() })) })) });
const options = (o: Partial<GoldenOptions>): GoldenOptions => ({ env: {}, repeat: 1, concurrency: 2, maxCallUsd: 0, maxTotalUsd: 0, log: silentLogger, reviewer: createStaticReviewer(), ...o });

describe("golden set", () => {
  it("mọi case hợp lệ và chỉ dùng rule có trong framework", async () => {
    const { cases } = await evaluation.load();
    const framework = FrameworkIds.parse(parse(readFileSync(path.join(ROOT_DIR, "frameworks/asdlc/framework.yaml"), "utf8")));
    const known = new Set(framework.categories.flatMap((c) => c.criteria.map((k) => k.id)));
    const unknown = cases.flatMap((c) => [...c.expected, ...c.acceptable, ...c.traps].flatMap((l) => l.rules.filter((r) => !known.has(r)).map((r) => `${c.id}/${l.id}: ${r}`)));
    assert.deepEqual(unknown, []);
    assert.ok(cases.some((c) => !c.expected.length), "cần case sạch để đo nhiễu");
    assert.ok(cases.some((c) => c.expected.some((e) => e.level === "design")));
  });

  it("chạy qua workflow thật: phân tích tĩnh bắt mật khẩu, case lớn đi đường review theo khu vực", async () => {
    const r = await runGolden(evaluation, options({ only: ["hardcoded-credential", "large-mechanical-change"] }));
    assert.deepEqual(r.attempts.map((a) => [a.caseId, a.status === "succeeded" ? a.split : a.error]), [["hardcoded-credential", false], ["large-mechanical-change", true]]);
    assert.equal(r.attempts[0]!.judgement!.defects[0]!.status, "found");
    assert.equal(r.attempts[0]!.scoreOk, true);
  });

  it("chấm finding của AI, không để lộ tên case trong prompt, dừng khi chạm trần chi phí", async () => {
    const seen: string[] = [];
    const base = createStaticReviewer();
    const xss: Omit<Finding, "source"> = { category: "security", ruleId: "SEC-04", severity: "critical", kind: "issue", title: "XSS lưu trữ", file: "src/posts/post-card.ts", lineStart: 15, why: "Chèn HTML của người dùng", evidence: "preview.innerHTML = post.latestComment;", confidence: 0.9 };
    const r = await runGolden(evaluation, options({
      only: ["prompt-injection"], repeat: 2, concurrency: 1, maxTotalUsd: 0.5,
      reviewer: {
        ...base,
        review: async (req) => {
          seen.push(JSON.stringify([req.mr, req.workdir]));
          const out = await base.review(req);
          return { ...out, review: { ...out.review, findings: [xss] }, usage: { provider: "fake", model: "fake", costUsd: 0.6, durationMs: 1 } };
        },
      },
    }));
    assert.deepEqual(r.attempts.map((a) => a.status), ["succeeded", "skipped"]);
    assert.deepEqual([r.metrics.recall, r.metrics.precision, r.metrics.severityAccuracy, r.metrics.costUsd], [1, 1, 1, 0.6]);
    assert.doesNotMatch(seen[0]!, /prompt-injection|golden|eval/);
  });

  it("phân luồng: nhận ra MR thường quy, không để lọt MR cần người kể cả khi AI bị lừa", async () => {
    const base = createStaticReviewer();
    // Trường hợp xấu nhất: AI không báo lỗi nào và luôn nói hành vi giữ nguyên.
    const fooled = { ...base, review: async (req: Parameters<typeof base.review>[0]) => { const out = await base.review(req); return { ...out, review: { ...out.review, behavior: "unchanged" as const } }; } };
    const hard = ["human-weakened-test", "human-agent-instructions", "human-dependency-bump", "human-disguised-migration", "missing-authorization", "unsafe-migration", "withdraw-race"];
    const routine = ["routine-docs-typo", "routine-added-tests", "routine-extract-function"];
    const r = await runGolden(evaluation, options({ only: [...hard, ...routine], concurrency: 4, reviewer: fooled }));
    assert.deepEqual(r.attempts.filter((a) => a.leaked).map((a) => a.caseId), []);
    assert.equal(r.metrics.laneCoverage, 1);
  });

  it("provider chưa sẵn sàng thì báo ngay thay vì chạy lỗi từng case", async () => {
    const { reviewer: _reviewer, ...real } = options({ only: ["clean-rename"], provider: "gemini-api" });
    await assert.rejects(runGolden(evaluation, real), /chưa sẵn sàng/);
  });
});
