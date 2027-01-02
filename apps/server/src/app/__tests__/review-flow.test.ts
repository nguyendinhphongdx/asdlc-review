import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../../kernel/config.js";
import { run } from "../../kernel/exec.js";
import { silentLogger } from "../../kernel/logger.js";
import type { ReviewerApi } from "../../modules/reviewer/index.js";
import type { MrInfo, ScmApi } from "../../modules/scm/index.js";
import { buildContainer, type Container } from "../container.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(here, "../../..");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();

describe("workflow review end-to-end (git thật, DB thật, AI giả)", () => {
  let tmp: string;
  let c: Container;
  let headSha = "";
  let baseSha = "";
  const notes: string[] = [];
  const inline: { file: string; line: number }[] = [];
  const hold = { on: false };
  /** Khác null = provider giả hỗ trợ phiên dùng chung; ghi lại lượt nào chạy trên phiên. */
  const sharedSession: { calls: string[] | null } = { calls: null };

  before(async () => {
    tmp = mkdtempSync(path.join(tmpdir(), "mrd-it-"));
    const origin = path.join(tmp, "origin");
    mkdirSync(origin);
    git(origin, "init", "-q", "-b", "main");
    writeFileSync(path.join(origin, "README.md"), "# Demo\n");
    writeFileSync(path.join(origin, "CLAUDE.md"), "# Rules\n- MUST use logger, never console.log\n");
    git(origin, "add", "."), git(origin, "commit", "-qm", "init");
    baseSha = git(origin, "rev-parse", "HEAD");
    git(origin, "checkout", "-q", "-b", "feature");
    mkdirSync(path.join(origin, "src"));
    writeFileSync(path.join(origin, "src/pay.ts"), `export function pay() {\n  const key = "AKIAABCDEFGHIJKLMNOP";\n  console.log("paying", key);\n  return 1;\n}\n`);
    git(origin, "add", "."), git(origin, "commit", "-qm", "add pay");
    headSha = git(origin, "rev-parse", "HEAD");

    const cfg = loadConfig({ DATA_DIR: path.join(tmp, "data"), DATABASE_URL: `file:${path.join(tmp, "t.db")}`, REDIS_URL: "memory" } as NodeJS.ProcessEnv);
    await run("npx", ["--no-install", "prisma", "db", "push", "--skip-generate", "--schema", "prisma/schema"], { cwd: SERVER_DIR, env: { DATABASE_URL: cfg.databaseUrl }, timeoutMs: 120_000 });

    const mr: MrInfo = {
      platform: "gitlab", projectPath: "team/demo", projectId: "1", projectWebUrl: "https://gl/team/demo", defaultBranch: "main", cloneUrl: origin, iid: 7, title: "Add pay", description: "",
      webUrl: "https://gl/team/demo/-/merge_requests/7", sourceBranch: "feature", targetBranch: "main", authorUsername: "Dev.An", authorName: "Dev An", state: "opened", draft: false,
      createdAt: new Date(), mergedAt: null, closedAt: null, headSha, baseSha, startSha: baseSha, headRef: "refs/heads/feature", commits: 1,
    };
    const scm = {
      isConfigured: () => true, getMergeRequest: async () => mr, gitAuth: () => ({ secrets: [] }),
      upsertSummaryNote: async (_m: MrInfo, body: string) => (notes.push(body), "https://gl/note/1"),
      postInline: async (_m: MrInfo, d: { file: string; line: number }) => (inline.push(d), true),
      parseUrl: () => null, parseProjectUrl: () => null, listOpen: async () => [], reply: async () => undefined, verifyWebhook: () => true, webhookConfigured: () => true, parseWebhook: () => null,
    } as unknown as ScmApi;
    const reviewer: ReviewerApi = {
      providers: async () => [], check: async () => ({ ok: true, model: "fake", durationMs: 1 }), describe: () => null, capabilities: () => null, classify: () => ({ kind: "flow-change", reasons: ["test"], locked: false }), sanitizeBlock: () => ({ error: "test" }),
      ask: async () => ({ text: "ok", costUsd: null }),
      openShared: async () => {
        const calls = sharedSession.calls;
        if (!calls) return null;
        calls.push("open");
        const usage = { provider: "claude-cli", model: "fake", costUsd: 0.05, durationMs: 1 };
        return {
          usage,
          review: async (req) => { calls.push(req.synthesis ? "synthesis" : `area:${req.focus?.label}`); return reviewer.review(req); },
          dispose: async () => void calls.push("dispose"),
        };
      },
      extractRules: async (req) => ({ rules: req.files.map((f) => ({ file: f.path, text: "MUST use logger, never console.log", level: "must" as const, scope: [], line: 2 })), usage: { provider: "claude-cli", model: "fake", costUsd: 0, durationMs: 1 } }),
      answerThreads: async () => ({ replies: [], usage: { provider: "claude-cli", model: "fake", costUsd: 0, durationMs: 1 } }),
      understand: async () => ({ text: "thiết kế hiện tại", usage: { provider: "claude-cli", model: "fake", costUsd: 0.01, durationMs: 1 } }),
      assessDesign: async () => ({ design: { verdict: "accept", summary: "ổn", concerns: [], focus: [], splitSuggestion: "" }, usage: { provider: "claude-cli", model: "fake", costUsd: 0.01, durationMs: 1 } }),
      review: async (req) => {
        // Test dừng: giữ lượt AI đến khi bị huỷ, giống tiến trình CLI bị kill.
        if (hold.on) await new Promise<never>((_, reject) => { req.signal?.addEventListener("abort", () => reject(Object.assign(new Error("đã dừng"), { name: "AbortError" }))); });
        return {
        blocks: [],
        review: { blocks: [], summary: "Thêm hàm thanh toán", intent: "Thêm pay()", strengths: [], overview: [], harnessUsed: ["CLAUDE.md"], checks: [{ ruleId: "ARC-01", status: "pass", note: "Đã đối chiếu cấu trúc thư mục" }], findings: [{ category: "conventions", ruleId: "CON-03", severity: "major", kind: "issue", title: "Dùng console.log thay vì logger", file: "src/pay.ts", lineStart: 3, lineEnd: null, why: "CLAUDE.md cấm console.log", evidence: null, suggestion: "Dùng logger", question: "Vì sao không dùng logger?", confidence: 0.9 }] },
        usage: { provider: "claude-cli", model: "fake", costUsd: 0.12, durationMs: 5 },
        };
      },
    };
    // Mặc định framework KHÔNG đăng comment; bản sao dùng cho test bật lên để kiểm tra đường đăng.
    const fwDir = path.join(tmp, "frameworks");
    cpSync(path.resolve(SERVER_DIR, "../../frameworks"), fwDir, { recursive: true });
    const yamlPath = path.join(fwDir, "asdlc/framework.yaml");
    writeFileSync(yamlPath, readFileSync(yamlPath, "utf8").replace("comments: false", "comments: true"));
    c = buildContainer({ ...cfg, frameworksDir: fwDir }, silentLogger, { scm, reviewer });
    await c.startWorkers();
  });

  after(async () => {
    await c.stop();
    rmSync(tmp, { recursive: true, force: true });
  });

  const input = { platform: "gitlab", projectPath: "team/demo", iid: 7, trigger: "manual" } as const;
  const waitRuns = async (n: number) => {
    for (let i = 0; i < 100; i++) {
      const { items } = await c.modules.reviews.listRuns({});
      if (items.filter((r) => r.status !== "running" && r.status !== "queued").length >= n) return items;
      await wait(100);
    }
    throw new Error("quá thời gian chờ review");
  };

  it("chạy trọn pipeline: phân tích tĩnh + AI + chấm điểm + đăng comment + lưu", async () => {
    assert.equal((await c.workflows.requestReview(input)).status, "queued");
    const [run1] = await waitRuns(1);
    assert.equal(run1!.status, "succeeded", run1!.error ?? "");
    const d = await c.modules.reviews.getRun(run1!.id);
    // Tự đăng comment thì phải để lại nhật ký để người dùng biết vừa đăng gì, ở đâu.
    const [post] = await c.modules.reviews.listComments();
    assert.deepEqual([post?.source, post?.runId, post?.iid, post?.url, post?.error], ["auto", run1!.id, 7, "https://gl/note/1", null]);

    assert.ok(d.findings.some((f) => f.source === "static" && f.ruleId === "SEC-01"), "phải bắt được secret");
    assert.ok(d.findings.some((f) => f.source === "ai" && f.ruleId === "CON-03"));
    // Checklist đầy đủ: mỗi rule một dòng; fail theo finding, rule AI không nhắc là unchecked; có danh sách file.
    // Nhật ký tiến trình được lưu cùng run (nguồn của SSE/replay).
    assert.ok(d.activity.length >= 8, `activity: ${d.activity.length}`);
    assert.ok(d.activity.some((a) => a.stage === "harness" && /file harness/.test(a.message)));
    assert.ok(d.activity.some((a) => a.stage === "score" && /Điểm/.test(a.message)));
    assert.ok(d.ruleChecks.length >= 30);
    assert.equal(d.ruleChecks.find((r) => r.ruleId === "CON-03")?.status, "fail");
    assert.equal(d.ruleChecks.find((r) => r.ruleId === "SEC-01")?.status, "fail");
    assert.equal(d.ruleChecks.find((r) => r.ruleId === "ARC-01")?.status, "pass");
    assert.ok(d.ruleChecks.some((r) => r.status === "unchecked"));
    assert.ok(d.files.some((f) => f.path === "src/pay.ts" && f.reviewed));
    assert.ok(!JSON.stringify(d.findings).includes("AKIAABCDEFGHIJKLMNOP"), "không được lưu secret thật");
    assert.ok(d.score! <= 30, `lộ secret → điểm bị chặn ≤ 30 (được ${d.score})`);
    assert.equal(d.grade, "F");
    assert.equal(d.verdict, "request_changes");
    assert.ok(d.gates.some((g) => g.id === "secret-leak"));
    assert.deepEqual(d.stageTimings && Object.keys(d.stageTimings).sort(), ["analysis", "clone", "framework", "harness", "publish", "queue", "review", "score"]);
    assert.ok(d.harnessFiles.includes("CLAUDE.md"));
    assert.equal(d.frameworkId, "asdlc");
    assert.equal(d.frameworkVersion, "1.0.0");
    assert.equal(typeof d.harnessReport?.score, "number");
    assert.ok(d.harnessReport!.items.find((i) => i.id === "instructions")!.points > 0, "CLAUDE.md được tính vào độ phủ");
    assert.equal(d.filesChanged, 1);
    assert.equal(d.mr.firstScore, d.score);
    assert.equal(notes.length, 1);
    assert.ok(notes[0]!.includes("mr-dashboard:summary") && notes[0]!.includes("Dùng console.log"));
    assert.ok(inline.some((i) => i.file === "src/pay.ts"));
  });

  it("không review lại cùng commit; ép review lại tạo vòng 2", async () => {
    assert.equal((await c.workflows.requestReview(input)).status, "already_reviewed");
    assert.equal((await c.workflows.requestReview({ ...input, force: true })).status, "queued");
    const items = await waitRuns(2);
    assert.equal(items.length, 2);
    assert.deepEqual(items.map((r) => r.round).sort(), [1, 2]);
  });

  it("bấm review: run xuất hiện NGAY ở trạng thái chờ, rồi báo trạng thái theo thời gian thực", async () => {
    const seen: string[] = [];
    const off = c.events.subscribe("reviews.run.status", (p) => { seen.push(`${p.status}:${p.stage}`); });
    const res = await c.workflows.requestReview({ ...input, force: true });
    assert.equal(res.status, "queued");
    assert.ok("runId" in res && res.runId);
    const now = await c.modules.reviews.getRun(res.runId);
    assert.ok(["queued", "running"].includes(now.status), `run phải có ngay, được ${now.status}`);
    assert.equal(seen[0], "queued:queue", "sự kiện đầu tiên phải là chờ trong hàng đợi");
    // Bấm lại khi run còn chờ/đang chạy: trả về chính run đó, không xếp chồng.
    const again = await c.workflows.requestReview({ ...input, force: true });
    if (again.status === "duplicate") assert.equal(again.runId, res.runId);
    for (let i = 0; i < 100 && (await c.modules.reviews.getRun(res.runId)).status !== "succeeded"; i++) await wait(100);
    off();
    const done = await c.modules.reviews.getRun(res.runId);
    assert.equal(done.status, "succeeded", done.error ?? "");
    assert.ok(seen.includes("running:start") && seen.includes("running:clone") && seen.includes("running:publish"), seen.join(","));
    assert.ok(typeof done.stageTimings.queue === "number");
  });

  it("dừng review đang chạy: tiến trình AI bị huỷ, run thành \"đã dừng\" và không đăng comment", async () => {
    const notesBefore = notes.length;
    hold.on = true;
    try {
      const res = await c.workflows.requestReview({ ...input, force: true });
      assert.equal(res.status, "queued");
      assert.ok("runId" in res && res.runId);
      for (let i = 0; i < 150 && (await c.modules.reviews.getRun(res.runId)).stage !== "review"; i++) await wait(100);
      assert.equal((await c.modules.reviews.getRun(res.runId)).stage, "review", "phải tới bước AI");
      const seen: string[] = [];
      const off = c.events.subscribe("reviews.run.cancelled", (p) => { seen.push(p.runId); });
      assert.deepEqual(await c.workflows.reviewActions.cancel(res.runId), { status: "cancelling" });
      for (let i = 0; i < 100 && (await c.modules.reviews.getRun(res.runId)).status === "running"; i++) await wait(100);
      off();
      const done = await c.modules.reviews.getRun(res.runId);
      assert.equal(done.status, "cancelled");
      assert.match(done.error ?? "", /dừng/);
      assert.deepEqual(seen, [res.runId]);
      assert.equal(notes.length, notesBefore, "run đã dừng không được đăng comment");
      await assert.rejects(c.workflows.reviewActions.cancel(res.runId), /đã kết thúc/);
    } finally {
      hold.on = false;
    }
  });

  it("cách xử lý theo luồng: repo chọn lưu nháp cho MR cần người thì không đăng comment, và đánh dấu được xếp sai", async () => {
    const repo = (await c.modules.repos.list())[0]!;
    const before = notes.length;
    await c.modules.repos.update(repo.id, { humanAction: "draft", routineAction: "comment" });
    try {
      const res = await c.workflows.requestReview({ ...input, force: true });
      assert.ok("runId" in res && res.runId);
      for (let i = 0; i < 100 && ["queued", "running"].includes((await c.modules.reviews.getRun(res.runId)).status); i++) await wait(100);
      const d = await c.modules.reviews.getRun(res.runId);
      assert.deepEqual([d.status, d.routing?.lane, notes.length, d.commentUrl], ["succeeded", "human", before, null]);
      assert.match(d.commentDraft ?? "", /cần người review trước khi merge: .*không có test/);
      await c.modules.reviews.setRoutingWrong(res.runId, true);
      assert.deepEqual(await c.modules.reviews.routingStats(repo.id, new Date(0)), { total: 1, routine: 0, notEnabled: 0, wrong: 1 });
    } finally {
      await c.modules.repos.update(repo.id, { humanAction: null, routineAction: null });
    }
  });

  it("tác giả được tạo thành viên và lên leaderboard", async () => {
    const members = await c.modules.identity.list();
    assert.equal(members.length, 1);
    assert.equal(members[0]!.identities[0]!.username, "dev.an");
    const lb = await c.modules.analytics.leaderboard({ from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 86_400_000) });
    assert.equal(lb.length, 1);
    assert.equal(lb[0]!.name, "Dev An");
    assert.equal(lb[0]!.secretLeaks, 1);
    assert.equal(lb[0]!.mrCount, 1);
    assert.equal(lb[0]!.avgReviewRounds, 4);
  });

  it("chat command", async () => {
    assert.ok((await c.workflows.chatCommand({ text: "help" })).includes("review"));
    assert.ok((await c.workflows.chatCommand({ text: "leaderboard 7d" })).includes("Dev An"));
  });

  it("review theo khu vực: file bị cắt khỏi diff chung nhưng đã soi theo khu vực không bị lưu là bỏ qua", async () => {
    const { workspace, analysis } = c.modules;
    const { prepare } = workspace;
    const { shouldSplit } = analysis;
    workspace.prepare = async (req) => ({ ...(await prepare(req)), omittedFiles: ["src/pay.ts"] });
    analysis.shouldSplit = () => ({ split: true, reason: "test" });
    try {
      const res = await c.workflows.requestReview({ ...input, force: true });
      assert.ok("runId" in res && res.runId);
      for (let i = 0; i < 100 && ["queued", "running"].includes((await c.modules.reviews.getRun(res.runId)).status); i++) await wait(100);
      const d = await c.modules.reviews.getRun(res.runId);
      assert.equal(d.status, "succeeded", d.error ?? "");
      assert.ok(d.files.some((f) => f.path === "src/pay.ts" && f.reviewed));
      assert.deepEqual(d.omittedFiles, []);
    } finally {
      workspace.prepare = prepare;
      analysis.shouldSplit = shouldSplit;
    }
  });

  it("review theo khu vực: T4 và tổng hợp chạy trên cùng một phiên, phiên được đóng sau cùng", async () => {
    const { analysis } = c.modules;
    const { shouldSplit, areas, packDiff } = analysis;
    const area = (id: string) => ({ id, label: id, files: [{ path: "src/pay.ts", additions: 5, deletions: 0, role: "logic" as const }], additions: 5, deletions: 0, risk: 0, riskReasons: [], noTests: false, dependsOn: [] });
    analysis.shouldSplit = () => ({ split: true, reason: "test" });
    analysis.areas = () => [area("một"), area("hai")];
    sharedSession.calls = [];
    try {
      const res = await c.workflows.requestReview({ ...input, force: true });
      assert.ok("runId" in res && res.runId);
      for (let i = 0; i < 100 && ["queued", "running"].includes((await c.modules.reviews.getRun(res.runId)).status); i++) await wait(100);
      const d = await c.modules.reviews.getRun(res.runId);
      assert.equal(d.status, "succeeded", d.error ?? "");
      const calls = sharedSession.calls;
      assert.equal(calls[0], "open");
      assert.deepEqual(calls.slice(1, 3).sort(), ["area:hai", "area:một"]);
      assert.deepEqual(calls.slice(3), ["synthesis", "dispose"]);
    } finally {
      sharedSession.calls = null;
      Object.assign(analysis, { shouldSplit, areas, packDiff });
    }
  });
});
