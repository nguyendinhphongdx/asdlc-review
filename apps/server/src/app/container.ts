import { createAgentModule } from "../modules/agent/index.js";
import { createAnalysisModule } from "../modules/analysis/index.js";
import { createAnalyticsModule } from "../modules/analytics/index.js";
import { createCoachingModule } from "../modules/coaching/index.js";
import { coachingHistory, coachingMembers, coachingWriter } from "./adapters/coaching.js";
import { createFrameworkModule } from "../modules/framework/index.js";
import { createHarnessModule } from "../modules/harness/index.js";
import { createIdentityModule } from "../modules/identity/index.js";
import { createPublisherModule } from "../modules/publisher/index.js";
import { createQueueModule } from "../modules/queue/index.js";
import { createReposModule } from "../modules/repos/index.js";
import { createReviewerModule } from "../modules/reviewer/index.js";
import { createReviewsModule } from "../modules/reviews/index.js";
import { createRoutingModule } from "../modules/routing/index.js";
import { createScmModule } from "../modules/scm/index.js";
import { createScoringModule } from "../modules/scoring/index.js";
import { createSecretsModule } from "../modules/secrets/index.js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createSettingsModule } from "../modules/settings/index.js";
import { createWorkspaceModule } from "../modules/workspace/index.js";
import type { Config } from "../kernel/config.js";
import { createDb } from "../kernel/db.js";
import { createEventBus } from "../kernel/event-bus.js";
import type { Logger } from "../kernel/logger.js";
import { createCredentials } from "./credentials.js";
import { resolveMasterKey } from "./secret-key.js";
import { memberDirectoryAdapter, paramsAdapter, runFactsAdapter, usageAdapter } from "./adapters/analytics.js";
import type { AppSettings, Modules } from "./modules.js";
import { createAgentChat } from "./workflows/agent-chat.js";
import { createReviewActions } from "./workflows/review-actions.js";
import { createRunControl } from "./workflows/run-control.js";
import { createAgentActions } from "./workflows/agent-actions.js";
import { createAgentTools } from "./agent-tools.js";
import { createFrameworkTools } from "./framework-tools.js";
import { createFrameworkChat } from "./workflows/framework-chat.js";
import type { ChatStep } from "../modules/reviewer/index.js";
import { createChatCommand } from "./workflows/chat-command.js";
import { createHandleScmEvent } from "./workflows/handle-event.js";
import { POLL_QUEUE, REVIEW_QUEUE } from "./workflows/mappers.js";
import { hostname } from "node:os";
import { createSyncModule } from "../modules/sync/index.js";
import { SYNC_TABLES, syncPorts } from "./adapters/sync.js";
import { onlyRunner } from "./workflows/sync-hooks.js";
import { createAutoMerge } from "./workflows/auto-merge.js";
import { createInbox } from "./inbox.js";
import { createStopOutdated } from "./workflows/supersede.js";
import { createRegisterRepo } from "./workflows/register-repo.js";
import { createRequestReview } from "./workflows/request-review.js";
import { createProgressHub } from "./progress.js";
import { createReviewMergeRequest } from "./workflows/review-merge-request.js";

/** Composition root: dựng module, nối port↔adapter, dựng workflow. */
export function buildContainer(config: Config, log: Logger, overrides: Partial<Modules> = {}) {
  const events = createEventBus(log.child("events"));
  const db = createDb(config.databaseUrl);

  const settings = createSettingsModule({
    db, events,
    defaults: {
      reviewProvider: config.REVIEW_PROVIDER, defaultFramework: "asdlc",
      providerModels: {}, aiRoles: { chat: { provider: "", model: "" } },
      passScore: 70, skipDrafts: true, incrementalReview: true, repoRules: true, diffBudgetChars: config.DIFF_BUDGET_CHARS, maxBudgetUsd: config.CLAUDE_MAX_BUDGET_USD,
      workDir: "", triggerMode: "polling", pollIntervalMin: config.POLL_INTERVAL_MIN > 0 ? config.POLL_INTERVAL_MIN : 5, autoReviewQuietMin: 10,
    },
  });
  // Thư mục clone/làm việc: mặc định trong DATA_DIR, đổi được trên UI (cache cập nhật khi cài đặt đổi).
  let workDir = "";
  const dirs = () => (workDir ? { reposDir: path.join(workDir, "repos"), runsDir: path.join(workDir, "runs") } : { reposDir: config.reposDir, runsDir: config.runsDir });
  const refreshDirs = () => settings.get("workDir").then((v) => { workDir = v; }).catch(() => undefined);
  events.subscribe("settings.changed", () => void refreshDirs());
  const identity = createIdentityModule({ db, events });
  const reviews = createReviewsModule({ db, events });

  const master = resolveMasterKey(config.MRD_SECRET_KEY, config.dataDir);
  const secrets = createSecretsModule({ db, masterKey: master.key });
  const credentials = createCredentials(config, secrets);

  const repos = createReposModule({ db, events });
  const reviewer = createReviewerModule({
      claude: { bin: config.CLAUDE_BIN, model: config.CLAUDE_MODEL, maxBudgetUsd: config.CLAUDE_MAX_BUDGET_USD, sharedSession: config.REVIEW_SHARED_SESSION, configDir: config.CLAUDE_CONFIG_DIR },
      codex: { bin: config.CODEX_BIN, model: config.CODEX_MODEL },
      gemini: { baseUrl: config.GEMINI_BASE_URL, model: config.GEMINI_MODEL },
      openai: { baseUrl: config.OPENAI_BASE_URL, model: config.OPENAI_MODEL },
      apiKeyFor: (auth) => credentials.aiKey(auth.keyId),
      timeoutMs: config.REVIEW_TIMEOUT_MIN * 60_000,
      logger: log.child("reviewer"),
    });
  const scm = createScmModule({ gitlab: credentials.gitlab, github: credentials.github, botMention: config.BOT_MENTION });
  const sync = createSyncModule({
    db, tables: SYNC_TABLES, dir: () => config.dataDir, appVersion: config.APP_VERSION, hostName: hostname(),
    ports: syncPorts({ secrets, scm: () => modules.scm, reviews, gitlabUrl: () => credentials.gitlab().baseUrl, applied: () => events.publish("settings.changed", { keys: ["*"] }) }),
  });
  const modules: Modules = {
    secrets,
    sync,
    scm,
    workspace: createWorkspaceModule({ reposDir: () => dirs().reposDir, runsDir: () => dirs().runsDir, keepWorktrees: config.KEEP_WORKTREES }),
    harness: createHarnessModule({ db }),
    framework: createFrameworkModule({ frameworksDir: config.frameworksDir, db }),
    analysis: createAnalysisModule(),
    reviewer,
    scoring: createScoringModule(),
    routing: createRoutingModule(),
    publisher: createPublisherModule(),
    queue: createQueueModule({ redisUrl: config.REDIS_URL, db, concurrency: config.REVIEW_CONCURRENCY, logger: log.child("queue") }),
    identity,
    repos,
    reviews,
    settings,
    agent: createAgentModule({ db }),
    analytics: createAnalyticsModule({ facts: runFactsAdapter(reviews), members: memberDirectoryAdapter(identity), params: paramsAdapter(settings), usage: usageAdapter(reviews, repos) }),
    coaching: createCoachingModule({ db, members: coachingMembers(identity), history: coachingHistory(reviews, repos), writer: coachingWriter(reviewer, settings) }),
    ...overrides, // dùng cho test: thay module thật bằng bản giả
  };

  const app: AppSettings = { publicUrl: config.PUBLIC_URL, contextBudgetChars: config.CONTEXT_BUDGET_CHARS, diffBudgetChars: config.DIFF_BUDGET_CHARS, botMention: config.BOT_MENTION };
  const progress = createProgressHub(events);
  const requestReview = onlyRunner(modules.sync, createRequestReview(modules, log.child("request"), progress));
  const runControl = createRunControl();
  const stopOutdated = createStopOutdated(modules, runControl, progress, log.child("review"));
  const autoMerge = createAutoMerge(modules, log.child("merge"));
  const inbox = createInbox(modules, requestReview, log.child("poll"), stopOutdated, autoMerge.waiting);
  const reviewActions = createReviewActions(modules, log.child("review"), runControl, progress);
  const agentTools = createAgentTools(modules, { postSummary: reviewActions.postComment });
  const frameworkTools = createFrameworkTools(modules);
  const chatLive = new Map<string, ChatStep[]>();
  const workflows = {
    requestReview,
    reviewMergeRequest: createReviewMergeRequest(modules, app, log.child("review"), progress, runControl),
    handleScmEvent: createHandleScmEvent(modules, requestReview, log.child("event"), stopOutdated),
    chatCommand: createChatCommand(modules, requestReview, { publicUrl: config.PUBLIC_URL }),
    registerRepo: createRegisterRepo(modules),
    agentChat: createAgentChat(modules, requestReview, log.child("agent"), agentTools, `http://127.0.0.1:${config.PORT}`, chatLive),
    reviewActions,
    agentActions: createAgentActions(modules, requestReview, log.child("agent")),
    frameworkChat: createFrameworkChat(modules, log.child("fw-chat"), frameworkTools, `http://127.0.0.1:${config.PORT}`, chatLive),
  };

  return {
    modules, workflows, inbox, agentTools, frameworkTools, chatLive, events, db, credentials, progress, publicUrl: config.PUBLIC_URL,
    storage: { dirs, defaults: { dataDir: config.dataDir, reposDir: config.reposDir, runsDir: config.runsDir } },
    /** Bật worker xử lý hàng đợi và poller (nếu cấu hình). */
    async startWorkers() {
      await refreshDirs();
      const r = await modules.secrets.load();
      if (r.failed.length) {
        // Khoá hiện tại khác khoá đã dùng để lưu (vd: trước đó chạy bản web dùng file `secret.key`, giờ desktop dùng keychain):
        // thử khoá cũ trong thư mục dữ liệu, giải mã được thì mã hoá lại bằng khoá hiện tại.
        const legacyFile = path.join(config.dataDir, "secret.key");
        const legacy = existsSync(legacyFile) ? readFileSync(legacyFile, "utf8").trim() : "";
        if (legacy.length >= 16 && legacy !== master.key && secrets.canStore) {
          const old = createSecretsModule({ db, masterKey: legacy });
          await old.load();
          const migrated: string[] = [];
          for (const k of r.failed) {
            const v = old.peek(k);
            if (v) { await secrets.set(k, v); migrated.push(k); }
          }
          if (migrated.length) log.info("đã chuyển secret sang khoá mã hoá hiện tại", { keys: migrated });
          r.failed = r.failed.filter((k) => !migrated.includes(k));
        }
        if (r.failed.length) log.warn("không giải mã được secret (sai khoá?) — hãy nhập lại ở Cài đặt → Kết nối", { keys: r.failed });
      }
      // Run còn "running" từ lần chạy trước là run bị bỏ dở (app dừng giữa chừng): đánh dấu lỗi để UI không treo "đang review".
      const orphans = await modules.reviews.failStale({ olderThanMs: 0, statuses: ["running", "queued"], reason: "Bị gián đoạn: ứng dụng đã dừng khi đang chờ/đang review. Bấm Review lại để chạy lại." });
      if (orphans) log.warn("đã đánh dấu lỗi các lần review bị bỏ dở", { count: orphans });
      modules.queue.process(REVIEW_QUEUE, workflows.reviewMergeRequest as never);
      void inbox.sync({ review: false }).catch(() => undefined); // nạp sẵn hộp MR khi khởi động (không tự review)
      // Poller luôn được đăng ký (tick mỗi phút) để đổi chế độ/chu kỳ trên UI có hiệu lực ngay, không cần khởi động lại.
      let lastPoll = 0, lastMerge = 0, lastSync = 0;
      modules.queue.process(POLL_QUEUE, (async () => {
        // Run treo quá lâu (quá hạn của provider) cũng coi là lỗi.
        await modules.reviews.failStale({ olderThanMs: 45 * 60_000, statuses: ["running", "queued"], reason: "Quá hạn: lần review chạy quá 45 phút không kết thúc." }).catch(() => 0);
        // Lấy dữ liệu (và quyền chạy) mới nhất trước khi merge hay review.
        if (Date.now() - lastSync >= 115_000) {
          lastSync = Date.now();
          await modules.sync.autoSync().catch((err) => log.warn("tự đồng bộ lỗi", { err: String(err).slice(0, 200) }));
        }
        const s = await settings.snapshot();
        // Tự merge quét theo chu kỳ ở cả chế độ webhook: pipeline xong không có sự kiện nào báo về.
        if (Date.now() - lastMerge >= s.pollIntervalMin * 60_000 - 5_000) {
          lastMerge = Date.now();
          if (await modules.sync.isRunner(true)) await autoMerge.sweep().catch((err) => log.warn("tự merge lỗi", { err: String(err).slice(0, 200) }));
        }
        if (s.triggerMode !== "polling" || Date.now() - lastPoll < s.pollIntervalMin * 60_000 - 5_000) return;
        lastPoll = Date.now();
        await inbox.sync({ review: true });
      }) as never, { concurrency: 1 });
      await modules.queue.repeat(POLL_QUEUE, "poll-open-mrs", {}, 60_000);
    },
    async stop() {
      await modules.queue.close();
      await db.$disconnect();
    },
  };
}
export type Container = ReturnType<typeof buildContainer>;
