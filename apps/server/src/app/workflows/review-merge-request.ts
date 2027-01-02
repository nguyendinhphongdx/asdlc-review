import { authorRepliedSince, readForReview } from "../discussion.js";
import { checkMrDescription, descriptionFindings } from "./mr-description.js";
import { collectAiFindings, mergeFindings } from "./collect-findings.js";
import { publishReview } from "./publish-review.js";
import { blockerCount, isPassed, staysQuiet } from "../pass.js";
import { prepareRules, repoRuleChecks } from "./repo-rules.js";
import { headMoved, stopReason, SUPERSEDED } from "./supersede.js";
import { harnessReportFor, harnessSummary } from "./harness-usage.js";
import { answerPending } from "./thread-replies.js";
import { canBuildOn, carryOverFindings, incrementalSummary, mergeChecks } from "./incremental.js";
import { routingFacts } from "./routing-facts.js";
import { reviewByAreas, type AreaFlowResult } from "./review-areas.js";
import type { AreaReportDto, Finding, ReviewJobData, ReviewReport } from "@mrd/contracts";
import { ModuleError } from "../../kernel/errors.js";
import type { ProgressHub } from "../progress.js";
import type { RunControl } from "./run-control.js";
import type { Logger } from "../../kernel/logger.js";
import type { Modules, AppSettings } from "../modules.js";
import { diagramNote } from "./diagram-note.js";
import { resolveAi, toSnapshot } from "./mappers.js";
const RETRYABLE = new Set(["upstream_error", "timeout", "internal"]);
/**
 * Pipeline review một MR: clone → harness → phân tích → AI → chấm điểm → publish → lưu.
 * Mỗi bước chỉ gọi API công khai của một module; không chứa quy tắc nghiệp vụ.
 */
export function createReviewMergeRequest(m: Modules, cfg: AppSettings, log: Logger, hub?: ProgressHub, control?: RunControl) {
  return async (job: ReviewJobData): Promise<void> => {
    const started = Date.now();
    // Run đã được tạo sẵn (status queued) lúc xếp hàng: nhận lại đúng run đó và báo "đang chạy" ngay,
    // trước mọi bước chậm (gọi API, clone) để UI không bao giờ thấy khoảng trống.
    const pre = job.runId && job.mrId ? { runId: job.runId, mrId: job.mrId } : null;
    let waitedMs = 0;
    if (pre) {
      const began = await m.reviews.beginRun(pre.runId);
      if (began.cancelled) { log.info("bỏ qua: run đã bị người dùng dừng khi còn xếp hàng", { runId: pre.runId }); return; }
      waitedMs = began.waitedMs;
      hub?.emit(pre.runId, pre.mrId, "queue", "info", `Worker đã nhận việc${waitedMs >= 1000 ? ` sau ${(waitedMs / 1000).toFixed(0)}s chờ` : ""}, đang lấy thông tin MR`);
    }
    const failEarly = async (reason: string) => {
      if (pre) await m.reviews.failRun(pre.runId, reason, hub?.backlog(pre.runId)).catch(() => undefined);
    };
    let mr: Awaited<ReturnType<Modules["scm"]["getMergeRequest"]>>;
    let repo: Awaited<ReturnType<Modules["repos"]["register"]>>;
    let rec: Awaited<ReturnType<Modules["reviews"]["upsertMr"]>>;
    try {
      mr = await m.scm.getMergeRequest(job.platform, job.projectPath, job.iid);
      repo = await m.repos.register({ platform: mr.platform, fullPath: mr.projectPath, webUrl: mr.projectWebUrl, defaultBranch: mr.defaultBranch });
      if (!repo.enabled) { await failEarly("Repo đang tắt nên không review."); return; }
      const memberId = await m.identity.resolveOrCreate(mr.platform, mr.authorUsername, mr.authorName);
      rec = await m.reviews.upsertMr(toSnapshot(mr, repo.id, memberId));
    } catch (err) {
      await failEarly(`Không lấy được thông tin MR: ${String((err as Error)?.message ?? err).slice(0, 300)}`);
      throw err;
    }
    if (!pre && !job.force && (await m.reviews.findRunByHead(rec.id, mr.headSha))) {
      log.info("bỏ qua: commit này đã được review", { iid: mr.iid, sha: mr.headSha.slice(0, 8) });
      return;
    }
    const settings = await m.settings.snapshot();
    const { provider, model } = resolveAi(settings, "review", repo);
    const previous = await m.reviews.latestSucceeded(rec.id);
    const runId = pre
      ? pre.runId
      : (await m.reviews.startRun({ mrId: rec.id, trigger: job.trigger, triggeredBy: job.triggeredBy, headSha: mr.headSha, baseSha: mr.baseSha, provider, commits: mr.commits })).runId;
    if (pre) await m.reviews.setProvider(runId, provider).catch(() => undefined);
    const rlog = log.child(`run:${runId.slice(-6)}`);
    const signal = control?.register(runId);
    const timings: Record<string, number> = {}, toolLog: string[] = [];
    if (pre) timings.queue = waitedMs;
    let lastSave = 0;
    const emit = (st: string, level: "info" | "tool" | "ai" | "warn" | "done", message: string) => {
      hub?.emit(runId, rec.id, st, level, message);
      if (level === "tool") toolLog.push(message); // nguyên văn (hub cắt ngắn), để biết AI đã mở file nào
      // Lưu nhật ký xuống DB định kỳ để vẫn xem được dù app dừng giữa chừng.
      if (hub && Date.now() - lastSave > 2000) { lastSave = Date.now(); void m.reviews.saveActivity(runId, hub.backlog(runId)).catch(() => undefined); }
    };
    const STAGE_LABEL: Record<string, string> = { clone: "Clone repository", framework: "Nạp framework", harness: "Nạp harness", analysis: "Phân tích tĩnh", review: "Review bằng AI", score: "Chấm điểm", publish: "Đăng comment" };
    const stage = async <T>(name: string, fn: () => Promise<T> | T): Promise<T> => {
      signal?.throwIfAborted(); // người dùng đã bấm Dừng: không bắt đầu bước mới
      await m.reviews.setStage(runId, name, timings);
      emit(name, "info", `Bắt đầu: ${STAGE_LABEL[name] ?? name}`);
      const t = Date.now();
      try {
        const out = await fn();
        emit(name, "done", `Xong: ${STAGE_LABEL[name] ?? name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
        return out;
      } catch (err) {
        if (signal?.aborted) throw err; // dừng chủ động: workflow sẽ ghi nhận, không phải lỗi
        emit(name, "warn", `Lỗi ở bước ${STAGE_LABEL[name] ?? name}: ${String((err as Error)?.message ?? err).slice(0, 200)}`);
        throw err;
      } finally {
        timings[name] = Date.now() - t;
      }
    };
    emit("clone", "info", `Nhận MR !${mr.iid} "${mr.title}" (${job.trigger}), provider ${provider}${model ? `, model ${model}` : ""}`);
    let ws: Awaited<ReturnType<Modules["workspace"]["prepare"]>> | undefined;
    try {
      const auth = m.scm.gitAuth(mr.platform);
      ws = await stage("clone", () =>
        m.workspace.prepare({ repoKey: `${mr.platform}/${mr.projectPath}`, runId, cloneUrl: mr.cloneUrl, authHeader: auth.header, secrets: auth.secrets, targetBranch: mr.targetBranch, headRef: mr.headRef, headSha: mr.headSha, baseSha: mr.baseSha, sinceSha: settings.incrementalReview === false ? null : previous?.headSha ?? null, diffBudgetChars: repo.diffBudgetChars ?? settings.diffBudgetChars }),
      );
      const dir = ws.dir;
      emit("clone", "info", `Diff ${ws.numstat.length} file${ws.omittedFiles.length ? `, ${ws.omittedFiles.length} file bị bỏ qua do vượt ngân sách` : ""}`);
      const repoConfigYaml = await m.harness.readRepoConfig(dir, { ref: ws.baseSha });
      const files = ws.numstat.map((n) => ({ path: n.file, additions: n.additions, deletions: n.deletions, binary: n.binary }));
      const { kind: hintKind, reasons: kindReasons, locked: kindLocked } = m.reviewer.classify(files, mr.title);
      emit("clone", "info", `Loại MR (gợi ý): ${hintKind} (${kindReasons.join("; ")})${kindLocked ? " — cố định theo file" : " — AI sẽ xác nhận sau khi đọc diff"}`);
      const fw = await stage("framework", async () =>
        m.framework.resolve({ frameworkId: repo.frameworkId ?? settings.defaultFramework, repoConfigYaml }),
      );
      emit("framework", "info", `Dùng framework ${fw.rubric.name} v${fw.rubric.version}${fw.repoConfig ? " + .asdlc.yml của repo" : ""}${fw.repoConfigError ? " (.asdlc.yml lỗi nên bị bỏ qua)" : ""}`);
      // Review tăng dần: lần trước đã review tới `previous.headSha` (là tổ tiên của head hiện tại) → chỉ đọc commit mới.
      // Đọc comment ngay trước khi review: lời giải thích đẩy lên sau commit vẫn được tính.
      const { list: discussion, pending } = await readForReview(m, mr, (level, msg) => emit("review", level, msg));
      const replied = !!previous && authorRepliedSince(discussion, new Date(previous.createdAt));
      const delta = ws.incremental && !replied && canBuildOn(previous, fw.rubric, mr.headSha) ? ws.incremental : undefined;
      const inc = delta && delta.files.length > 0 && delta.files.length <= 40 && !delta.omittedFiles.length && delta.diff.length <= cfg.diffBudgetChars / 2 ? delta : undefined;
      const incFiles = new Set(inc?.files ?? []);
      if (inc) emit("review", "info", `Review tăng dần: chỉ đọc ${inc.files.length} file đổi từ commit ${inc.sinceSha.slice(0, 8)} (lần review trước); kết quả cũ của file còn lại được giữ`);
      else if (ws.incremental) emit("review", "info", `Review đầy đủ: ${replied ? "tác giả đã phản hồi, cần xét lại cả góp ý cũ" : !delta ? "bộ tiêu chí đã đổi" : !delta.files.length ? "commit mới không đổi file nào của MR" : "phần thay đổi mới quá lớn"} nên không dùng chế độ tăng dần`);
      const harness = await stage("harness", () => m.harness.load(dir, { changedFiles: files.map((f) => f.path), budgetChars: cfg.contextBudgetChars, extraDocGlobs: fw.repoConfig?.docs, ref: ws!.baseSha }));
      const agentic = m.reviewer.capabilities(provider)?.repoAccess ?? true;
      const harnessReport = m.harness.coverage({
        discovered: harness.discovered,
        contents: harness.files.map((f) => ({ path: f.path, kind: f.kind, content: f.content })),
        repoConfig: { present: Boolean(repoConfigYaml?.trim()), valid: Boolean(repoConfigYaml?.trim()) && !fw.repoConfigError, error: fw.repoConfigError, hasDocs: Boolean(fw.repoConfig?.docs?.length), hasIgnore: Boolean(fw.repoConfig?.ignore?.length) },
      });
      const analysis = await stage("analysis", () => m.analysis.analyze({ diff: ws!.diff, files, mrDescription: mr.description, ignore: fw.repoConfig?.ignore }));
      emit("analysis", "info", `Phân tích tĩnh: ${analysis.findings.length} finding`);
      const stats = { filesChanged: files.length, additions: files.reduce((s, f) => s + f.additions, 0), deletions: files.reduce((s, f) => s + f.deletions, 0) };
      const notebook = await m.agent.notebook(repo.id, files.map((f) => f.path));
      if (notebook.length) emit("review", "info", `Áp dụng ${notebook.length} mục bộ nhớ của repo`);
      const notes = (await m.agent.listNotes(rec.id)).map((n) => ({ author: n.author, text: n.text, createdAt: n.createdAt }));
      if (notes.length) emit("review", "info", `Nạp ${notes.length} ghi chú của người cho MR này`);
      const previousRound = previous
        ? { round: previous.round, findings: previous.findings.filter((f) => !inc || (f.file && incFiles.has(f.file))).map((f) => ({ title: f.title, file: f.file ?? null, line: f.lineStart ?? null, severity: f.severity, status: (f.feedback === "fixed" ? "fixed" : f.feedback === "disagree" ? "dismissed" : "open") as "fixed" | "dismissed" | "open" })) }
        : null;
      if (previousRound?.findings.length) emit("review", "info", `Nạp kết quả vòng ${previousRound.round}: ${previousRound.findings.length} góp ý để kiểm tra lại`);
      const lessonObjs = (await m.agent.listLessons(repo.id, "active")).filter((l) => notebook.some((n) => n.endsWith(l.text)));
      const aiContext = {
        lessons: lessonObjs.map((l) => ({ kind: l.kind, paths: l.paths, text: l.text })),
        notes,
        previousRound: previousRound ? { ...previousRound, score: previous?.score ?? null } : null,
        sources: [
          { id: "memory", label: "Bộ nhớ repo", chars: notebook.join("\n").length },
          { id: "notes", label: "Ghi chú MR", chars: notes.reduce((s, n) => s + n.text.length, 0) },
          { id: "discussion", label: "Comment trên MR", chars: discussion.reduce((s, n) => s + n.text.length, 0) },
          { id: "previous", label: "Vòng trước", chars: previousRound ? previousRound.findings.reduce((s, f) => s + f.title.length + 30, 0) : 0 },
        ],
      };
      // T0: bản đồ khu vực (tất định). MR lớn/vượt ngân sách thì review theo khu vực (T2 → T3 → T4) rồi tổng hợp.
      const byFile = m.analysis.splitDiff(ws.diff);
      const areas = m.analysis.areas({ files, diff: ws.diff });
      const decision = inc ? { split: false, reason: `review tăng dần (${inc.files.length} file mới)` } : m.analysis.shouldSplit({ files: files.length, lines: stats.additions + stats.deletions, areas: areas.length, omitted: ws.omittedFiles.length });
      emit("analysis", "info", `Khu vực thay đổi: ${areas.length}${areas.length ? ` (${areas.slice(0, 4).map((a) => a.label).join(", ")}${areas.length > 4 ? "…" : ""})` : ""} · ${decision.split ? `review theo khu vực: ${decision.reason}` : `một lượt: ${decision.reason}`}`);
      const record = (kind: "review" | "synthesis" | "design_map" | "design" | "area", label: string, u: { tokens?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } | undefined; provider: string; model: string; costUsd: number | null; durationMs: number }) =>
        void m.reviews.recordUsage({ runId, mrId: rec.id, kind, label, provider: u.provider, model: u.model, tokens: u.tokens, costUsd: u.costUsd, durationMs: u.durationMs });
      const repoRules = await prepareRules({ m, enabled: settings.repoRules, repoId: repo.id, harness, changed: ws.numstat.map((n) => n.file), ai: { provider, model, workdir: dir, maxBudgetUsd: settings.maxBudgetUsd, signal }, record: (u) => record("review", "Rút luật repo", u), emit: (level, msg) => emit("harness", level, msg) });
      emit("harness", "info", harnessSummary(harness, agentic, repoRules.files));
      const baseReq = {
        provider, model, workdir: dir, maxBudgetUsd: settings.maxBudgetUsd, range: { baseSha: ws.baseSha, headSha: ws.headSha },
        mr: { iid: mr.iid, title: mr.title, description: mr.description, author: mr.authorUsername, sourceBranch: mr.sourceBranch, targetBranch: mr.targetBranch, webUrl: mr.webUrl },
        rubric: fw.rubric,
        harness: { files: repoRules.files, tree: harness.tree, discovered: harness.discovered.map((d) => d.path) },
        stats, mrKind: hintKind, mrKindLocked: kindLocked, mrKindReasons: kindReasons, changedFiles: inc ? inc.files : ws.numstat.map((n) => n.file), ...(repoRules.rules.length ? { repoRules: repoRules.rules } : {}), ...(inc ? { incremental: { sinceSha: inc.sinceSha, files: inc.files } } : {}), notebook, notes, ...(discussion.length ? { discussion } : {}), ...(previousRound?.findings.length ? { previousRound } : {}),
        onActivity: (a: { kind: "tool" | "ai"; message: string }) => emit("review", a.kind, a.message),
        ...(signal ? { signal } : {}),
      };
      const { ai, flow: f } = await stage("review", async (): Promise<{ ai: Awaited<ReturnType<Modules["reviewer"]["review"]>>; flow: AreaFlowResult | null }> => {
        if (!decision.split) {
          const single = await m.reviewer.review({ ...baseReq, diff: inc ? inc.diffForPrompt : ws!.diffForPrompt, omittedFiles: inc ? inc.omittedFiles : ws!.omittedFiles, staticFindings: inc ? analysis.findings.filter((x) => x.file && incFiles.has(x.file)) : analysis.findings });
          record("review", "", single.usage);
          return { ai: single, flow: null };
        }
        const { onActivity: _unused, ...shared } = baseReq;
        void _unused;
        // Phiên dùng chung cho T4 và lượt tổng hợp; luôn xoá khi xong, lỗi hoặc bị dừng.
        const session: { shared: Awaited<ReturnType<Modules["reviewer"]["openShared"]>> } = { shared: null };
        try {
        const flow = await reviewByAreas({
          openShared: async () => (session.shared = await m.reviewer.openShared({ ...shared, onActivity: (a) => emit("review", a.kind, `[phiên chung] ${a.message}`) })),
          m, record, ...(signal ? { signal } : {}), emit: (level, msg) => emit("review", level, msg), provider, model, workdir: dir, maxBudgetUsd: settings.maxBudgetUsd, repoId: repo.id, baseSha: ws!.baseSha, headSha: ws!.headSha, rubric: fw.rubric,
          mr: { title: mr.title, description: mr.description }, areas, byFile, diffBudget: cfg.diffBudgetChars, base: shared, staticFindings: analysis.findings,
          harnessText: harness.files.filter((f) => f.kind === "asdlc" || f.kind === "instructions").map((f) => `## ${f.path}\n${f.content}`).join("\n\n").slice(0, 24_000),
        });
        emit("review", "info", `Tổng hợp: ghép ${flow.findings.length} finding của ${areas.length} khu vực, vẽ tổng quan và checklist`);
        const ai = await (session.shared ?? m.reviewer).review({
          ...baseReq, diff: m.analysis.digest(areas, byFile), omittedFiles: flow.omitted, staticFindings: [...analysis.findings, ...flow.findings],
          synthesis: { areas, designMaps: flow.maps.map((x) => ({ area: x.area, text: x.text })), design: flow.design, leads: flow.leads },
        });
        record("synthesis", "", ai.usage);
        return { ai, flow };
        } finally {
          await session.shared?.dispose().catch((err) => rlog.warn("xoá phiên AI dùng chung lỗi", { err: String(err) }));
        }
      });
      if (f) { ai.usage = { ...ai.usage, costUsd: (ai.usage.costUsd ?? 0) + f.costUsd, ...(f.tokens || ai.usage.tokens ? { tokens: { inputTokens: (ai.usage.tokens?.inputTokens ?? 0) + (f.tokens?.inputTokens ?? 0), outputTokens: (ai.usage.tokens?.outputTokens ?? 0) + (f.tokens?.outputTokens ?? 0), cacheReadTokens: (ai.usage.tokens?.cacheReadTokens ?? 0) + (f.tokens?.cacheReadTokens ?? 0), cacheWriteTokens: (ai.usage.tokens?.cacheWriteTokens ?? 0) + (f.tokens?.cacheWriteTokens ?? 0) } } : {}) }; ai.review.harnessUsed = [...new Set([...ai.review.harnessUsed, ...f.harnessUsed])]; }
      const carried = inc && previous ? carryOverFindings(previous.findings, incFiles) : [];
      const areaReport: AreaReportDto = { split: decision.split, reason: decision.reason, areas, passes: f?.passes ?? [], design: f?.design ?? null, maps: f?.maps ?? [], ...(inc ? { incremental: { sinceSha: inc.sinceSha, files: inc.files, carried: carried.length } } : {}) };
      const notReviewed = f ? f.omitted : inc ? inc.omittedFiles : ws.omittedFiles;
      const mrDescription = checkMrDescription({ title: mr.title, description: mr.description }, fw.rubric.mrDescription);
      if (mrDescription.docs.length) emit("review", mrDescription.missingRequired ? "warn" : "info", mrDescription.missingRequired ? `Mô tả MR thiếu ${mrDescription.missingRequired} tài liệu bắt buộc: ${mrDescription.docs.filter((d) => d.required && !d.found).map((d) => d.kind).join(", ")}` : "Mô tả MR đủ tài liệu bắt buộc theo chuẩn của framework");
      const overview = (fw.rubric.overview?.sections ?? []).filter((s) => s.enabled).flatMap((s) => {
        const r = (ai.review.overview.length || !inc || !previous ? ai.review.overview : previous.overview.map((o) => ({ id: o.id, text: o.text, bullets: o.bullets, verdict: o.verdict }))).find((o) => o.id === s.id);
        return r ? [{ id: s.id, title: s.title, kind: s.kind, text: r.text, bullets: r.bullets, verdict: s.kind === "verdict" ? (r.verdict ?? null) : null }] : [];
      });
      // Dẫn chứng phải là code thật: đối chiếu với checkout trước khi chấm điểm và đăng.
      const changed = new Set(ws.numstat.map((n) => n.file));
      const fromAi = await collectAiFindings({ dir, changed, anchor: m.analysis.anchorEvidence, rubric: fw.rubric, main: ai.review.findings.map((x): Finding => ({ ...x, source: "ai" })), byArea: f?.findings ?? [], design: f?.design ?? null, statics: analysis.findings, emit: (level, msg) => emit("review", level, msg) });
      let findings: Finding[] = mergeFindings([...analysis.findings, ...descriptionFindings(mrDescription, fw.rubric.mrDescription, fw.rubric.categories[0]?.id ?? "scope")], [...fromAi.byArea, ...fromAi.design, ...carried, ...fromAi.main], (level, msg) => emit("review", level, msg));
      // Tác giả đã phản hồi trong luồng: đọc, đối chiếu code và soạn câu trả lời. Đã đạt ngưỡng thì dừng, không đôi co thêm.
      if ((job.trigger === "poll" || job.trigger === "webhook") && repo.autoReview && (await headMoved(m, mr))) control?.abort(runId, SUPERSEDED);
      signal?.throwIfAborted(); // dừng ở đây thì không đăng kết quả của commit cũ
      const numstat = ws.numstat, parsed = m.analysis.parseDiff(ws.diff);
      const route = () => m.routing.decide(routingFacts({ mr, numstat, diff: parsed, harness, split: decision.split, areas, behavior: ai.review.behavior ?? null, previous: inc ? (previous?.routing ?? null) : undefined, findings, unreviewed: notReviewed, repoConfigError: fw.repoConfigError }), fw.rubric.routing, fw.rubric);
      // Luồng không phụ thuộc finding nên biết trước khi trả lời comment; kết quả đạt/chưa tính lại sau đó.
      const { lane } = route(), action = (lane === "routine" ? repo.routineAction : repo.humanAction) ?? (fw.rubric.publish.comments ? "comment" : "draft");
      const publishComments = action === "comment";
      const answered = await answerPending({
        m, pending: publishComments ? pending : [], findings, rubric: fw.rubric, changedLines: analysis.changedLines, signal, emit: (level, msg) => emit("review", level, msg),
        request: { provider, model, workdir: dir, maxBudgetUsd: settings.maxBudgetUsd, language: fw.rubric.language, mr: { title: mr.title }, onActivity: (a) => emit("review", a.kind, `[trả lời] ${a.message}`) },
      });
      findings = answered.findings;
      if (answered.usage) {
        record("review", "Trả lời comment", answered.usage);
        ai.usage = { ...ai.usage, costUsd: (ai.usage.costUsd ?? 0) + (answered.usage.costUsd ?? 0) };
      }
      const score = await stage("score", () => m.scoring.score({ rubric: fw.rubric, findings, changedLines: analysis.changedLines }));
      const routing = route();
      emit("score", "info", `Phân luồng: ${routing.lane === "routine" ? "thường quy" : `cần người (${routing.reasons.map((r) => r.text).join("; ")})`}`);
      const passScore = await m.settings.get("passScore"), passed = isPassed(score.total, blockerCount(findings), passScore);
      const quiet = staysQuiet({ trigger: job.trigger, passed, previousPassed: !!previous && isPassed(previous.score, blockerCount(previous.findings), passScore), previousCommentUrl: previous?.commentUrl });
      const scored = findings.map((f, i) => ({ ...f, deduction: score.deductions[i] ?? 0 }));
      const harnessLoad = harnessReportFor({ harness, files: repoRules.files, agentic, messages: toolLog, dir, cited: ai.review.harnessUsed });
      const opened = harnessLoad.items.filter((x) => x.opened).map((x) => x.path);
      if (agentic) emit("review", "info", `AI đã mở ${opened.length} file harness${opened.length ? `: ${opened.slice(0, 5).join(", ")}${opened.length > 5 ? "…" : ""}` : ""}`);
      const mrKind = ai.mrKind ?? (inc ? previous?.mrKind : null) ?? hintKind;
      if (ai.mrKindChanged) emit("review", "info", `Loại MR: ${hintKind} → AI đổi thành ${mrKind}${ai.mrKindReason ? ` (${ai.mrKindReason})` : ""}`);
      else emit("review", "info", `Loại MR: ${mrKind}${kindLocked ? " (cố định theo file)" : " (AI đồng ý)"}`);
      if (mrKind) { const n = diagramNote(mrKind, fw.rubric.overview?.views, ai.blocksRaw ?? 0, ai.blocks.length); emit("review", n.level, n.message); }
      emit("review", "info", `AI trả ${ai.review.findings.length} finding, ${ai.review.checks.length} mục checklist${ai.usage.costUsd != null ? `, chi phí $${ai.usage.costUsd.toFixed(2)}` : ""}`);
      const checked = inc && previous ? mergeChecks(previous.ruleChecks, ai.review.checks) : ai.review.checks;
      const ruleChecks = [...m.scoring.checklist(fw.rubric, checked, findings), ...repoRuleChecks(repoRules.rules, checked, findings)];
      const omitted = new Set(notReviewed);
      const fileList = ws.numstat.map((n) => ({ path: n.file, additions: n.additions, deletions: n.deletions, binary: n.binary, reviewed: !omitted.has(n.file) }));
      const baseSummary = inc ? incrementalSummary({ sinceSha: inc.sinceSha, files: inc.files, text: ai.review.summary, findings, language: fw.rubric.language }) : ai.review.summary;
      const summary = fw.repoConfigError ? `${baseSummary}\n\n⚠️ ${fw.repoConfigError}` : baseSummary;
      const report: ReviewReport = {
        mr: { title: mr.title, iid: mr.iid, webUrl: mr.webUrl, author: mr.authorUsername, sourceBranch: mr.sourceBranch, targetBranch: mr.targetBranch, headSha: mr.headSha },
        score, summary, intent: ai.review.intent, strengths: ai.review.strengths, findings: scored,
        stats: { ...stats, durationSec: Math.round((Date.now() - started) / 1000) },
        harnessFiles: [...new Set([...ai.review.harnessUsed, ...opened])], // không có thì để trống, không nhận vơ cả kho
        frameworkLabel: `${fw.rubric.name} v${fw.rubric.version}`, provider, dashboardUrl: `${cfg.publicUrl}/reviews/${runId}`, language: fw.rubric.language,
        omittedFiles: notReviewed, needsHuman: routing.reasons.filter((r) => r.code !== "not-enabled").map((r) => r.text),
      };
      emit("score", "info", `Điểm ${score.total} · hạng ${score.grade} · ${score.verdict}${score.gates.length ? ` · cổng: ${score.gates.map((g) => g.id).join(", ")}` : ""}`);
      let commentUrl = quiet ? previous!.commentUrl! : undefined; // đăng lỗi thì MR vẫn mang comment cũ
      let inlineCount = 0;
      let publishError: string | null = null;
      if (publishComments) { // đã tắt: chỉ giữ bản nháp trong app
        await stage("publish", async () => {
          const out = await publishReview({ m, mr, report, rubric: fw.rubric, findings: scored, previous: previous?.findings ?? [], pending, replies: passed ? [] : answered.replies, botMention: cfg.botMention, summaryOnly: quiet });
          ({ commentUrl = commentUrl, inlineCount, error: publishError } = out);
          if (out.error) rlog.warn("đăng comment lỗi (kết quả vẫn được lưu)", { err: out.error.slice(0, 300) });
        });
        await m.reviews.recordComment({ mrId: rec.id, runId, source: "auto", url: commentUrl, inlineCount, excerpt: summary, error: publishError });
      }
      if (publishComments && quiet) emit("publish", "info", "MR đã đạt và vẫn đạt: chỉ cập nhật comment tổng hợp, không thêm comment mới");
      else if (!publishComments) emit("publish", "info", `Không tự đăng comment lên MR (${lane === "routine" ? "MR thường quy" : "MR cần người"}: repo hoặc framework chọn chỉ lưu nháp); sửa bản nháp bên dưới rồi bấm Đăng nếu muốn`);
      emit("publish", "done", "Hoàn tất review");
      await m.reviews.completeRun(runId, {
        activity: hub?.backlog(runId),
        score: score.total, rawScore: score.rawTotal, grade: score.grade, verdict: score.verdict, gates: score.gates,
        summary, intent: ai.review.intent, strengths: ai.review.strengths, harnessFiles: report.harnessFiles, ...stats,
        blocks: ai.blocks.length || !inc || !previous ? ai.blocks : previous.blocks, mrKind, routing, areaReport, durationMs: Date.now() - started, costUsd: ai.usage.costUsd, tokens: ai.usage.tokens ?? null, model: ai.usage.model, commentUrl, commentDraft: m.publisher.renderSummary(report).replace(m.publisher.summaryMarker, "").trim(), stageTimings: timings, omittedFiles: notReviewed, ruleChecks, harnessLoad, overview, mrDescription, aiContext, files: fileList, harnessReport, frameworkId: fw.rubric.id, frameworkVersion: fw.rubric.version,
        findings: scored.map((f) => ({ ...f })),
        categoryScores: score.categories,
      });
      rlog.info("hoàn tất review", { iid: mr.iid, score: score.total, grade: score.grade, findings: findings.length, ms: Date.now() - started });
    } catch (err) {
      if (signal?.aborted) {
        const why = stopReason(signal);
        emit("review", "warn", why);
        rlog.info("review bị dừng", { iid: mr.iid, why, ms: Date.now() - started });
        await m.reviews.cancelRun(runId, why, hub?.backlog(runId));
        return;
      }
      const e = err instanceof ModuleError ? err : new ModuleError("app", "internal", String((err as Error)?.message ?? err), err);
      rlog.error("review thất bại", { err: e.message.slice(0, 400) });
      emit("clone", "warn", `Review thất bại: ${e.message.slice(0, 200)}`);
      await m.reviews.failRun(runId, e.message, hub?.backlog(runId));
      if (RETRYABLE.has(e.code)) throw e;
    } finally {
      control?.release(runId);
      await ws?.dispose().catch((err) => rlog.warn("dọn workspace lỗi", { err: String(err) }));
    }
  };
}
