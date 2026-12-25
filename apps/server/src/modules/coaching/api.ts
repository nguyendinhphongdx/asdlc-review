import type { MemberProfileDto, MemberSummaryDto } from "@mrd/contracts";
import { systemClock, type Clock } from "../../kernel/clock.js";
import type { Db } from "../../kernel/db.js";
import { ModuleError } from "../../kernel/errors.js";
import { parsePlan, PLAN_SYSTEM, planPrompt } from "./domain/plan.js";
import { computeMonths, computeStats } from "./domain/stats.js";
import { computeIssues, computeMrs, followUp, scoreSummary, summarize } from "./domain/profile.js";
import { PlanRepository } from "./infra/repository.js";
import type { HistorySource, MemberSource, PlanWriter } from "./ports.js";

export interface CoachingDeps {
  db: Db;
  members: MemberSource;
  history: HistorySource;
  writer: PlanWriter;
  clock?: Clock;
}

export interface CoachingApi {
  profile(memberId: string): Promise<MemberProfileDto>;
  /** Tóm tắt của mọi thành viên có MR đã review. */
  summaries(): Promise<MemberSummaryDto[]>;
  /** Gọi AI lập kế hoạch cải thiện từ lịch sử hiện tại và lưu lại (các bản cũ giữ nguyên để theo dõi). */
  createPlan(memberId: string): Promise<MemberProfileDto>;
  removePlan(planId: string): Promise<void>;
}

const DAYS = 180;

export function createCoachingModule(deps: CoachingDeps): CoachingApi {
  const repo = new PlanRepository(deps.db);
  const clock = deps.clock ?? systemClock;
  const since = () => new Date(clock.now().getTime() - DAYS * 86_400_000);
  const profile = async (memberId: string): Promise<MemberProfileDto> => {
    const member = await deps.members.get(memberId);
    const all = await deps.history.history(since());
    const history = all.filter((m) => m.memberId === memberId);
    const mrs = computeMrs(history);
    const plans = (await repo.list(memberId)).map((p) => ({ ...p, createdAt: p.createdAt.toISOString(), followUp: followUp(history, p.createdAt, p.focus) }));
    return { member, days: DAYS, mrCount: mrs.length, ...scoreSummary(history), stats: computeStats(history), team: computeStats(all.filter((m) => m.memberId)), months: computeMonths(history, clock.now()), issues: computeIssues(history), mrs, plans };
  };
  return {
    profile,
    async summaries() {
      const all = await deps.history.history(since());
      const ids = [...new Set(all.map((m) => m.memberId).filter((id): id is string => !!id))];
      return ids.map((id) => summarize(id, all.filter((m) => m.memberId === id)));
    },
    async createPlan(memberId) {
      const p = await profile(memberId);
      if (!p.mrCount) throw new ModuleError("coaching", "invalid_input", "Thành viên này chưa có MR nào được review nên chưa lập được kế hoạch");
      const out = await deps.writer.write(PLAN_SYSTEM, planPrompt(p.issues, p.mrs, p.plans[0] ?? null, p.months));
      let content;
      try {
        content = parsePlan(out.text, new Set(p.issues.map((i) => i.key)));
      } catch (err) {
        throw new ModuleError("coaching", "upstream_error", "AI không trả kế hoạch đúng định dạng, hãy thử lại", err);
      }
      await repo.create(memberId, content, { createdAt: clock.now(), basedOnMrs: p.mrCount, model: out.model, costUsd: out.costUsd });
      return profile(memberId);
    },
    removePlan: (id) => repo.remove(id),
  };
}
