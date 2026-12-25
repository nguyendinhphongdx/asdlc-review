import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { HistorySource, MemberSource, PlanWriter } from "../../modules/coaching/index.js";
import type { IdentityApi } from "../../modules/identity/index.js";
import type { ReposApi } from "../../modules/repos/index.js";
import type { ReviewerApi } from "../../modules/reviewer/index.js";
import type { ReviewsApi } from "../../modules/reviews/index.js";
import type { SettingsApi } from "../../modules/settings/index.js";
import { resolveAi } from "../workflows/mappers.js";

/** Nối port của `coaching` với các module khác. */
export const coachingMembers = (identity: IdentityApi): MemberSource => ({
  async get(id) {
    const m = await identity.get(id);
    return { id: m.id, name: m.displayName, team: m.team ?? null, role: m.role ?? null, avatarUrl: m.avatarUrl, accounts: m.identities.map((i) => `${i.platform}:${i.username}`) };
  },
});

export const coachingHistory = (reviews: ReviewsApi, repos: ReposApi): HistorySource => ({
  async history(since) {
    const [mrs, list] = await Promise.all([reviews.facts({ from: since, to: new Date() }), repos.list()]);
    const names = new Map(list.map((r) => [r.id, r.fullPath]));
    return mrs.map((m) => ({ ...m, repoName: names.get(m.repositoryId) ?? m.repositoryId }));
  },
});

/** Dùng model của vai "chat"; chạy trong thư mục trống vì việc này không cần đọc gì trên máy. */
export const coachingWriter = (reviewer: ReviewerApi, settings: SettingsApi): PlanWriter => ({
  async write(system, user) {
    const { provider, model } = resolveAi(await settings.snapshot(), "chat");
    const workdir = await mkdtemp(path.join(os.tmpdir(), "mrd-plan-"));
    try {
      const res = await reviewer.ask({ provider, model, system, user, workdir });
      return { text: res.text, model: model || provider, costUsd: res.costUsd };
    } finally {
      await rm(workdir, { recursive: true, force: true });
    }
  },
});
