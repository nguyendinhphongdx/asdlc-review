import { AGENT_SYNC } from "../../modules/agent/index.js";
import { COACHING_SYNC } from "../../modules/coaching/index.js";
import { FRAMEWORK_SYNC } from "../../modules/framework/index.js";
import { HARNESS_SYNC } from "../../modules/harness/index.js";
import { IDENTITY_SYNC } from "../../modules/identity/index.js";
import { REPOS_SYNC } from "../../modules/repos/index.js";
import { REVIEWS_SYNC } from "../../modules/reviews/index.js";
import { SETTINGS_SYNC } from "../../modules/settings/index.js";
import type { ReviewsApi } from "../../modules/reviews/index.js";
import type { ScmApi } from "../../modules/scm/index.js";
import type { SecretsApi } from "../../modules/secrets/index.js";
import type { SyncPorts } from "../../modules/sync/index.js";

/** Thứ tự: thành viên và repo trước, MR/review sau, để ghép id theo khoá tự nhiên được từ cha xuống con. */
export const SYNC_TABLES = [...IDENTITY_SYNC, ...FRAMEWORK_SYNC, ...REPOS_SYNC, ...REVIEWS_SYNC, ...AGENT_SYNC, ...COACHING_SYNC, ...HARNESS_SYNC, ...SETTINGS_SYNC];
const KEY = "sync.password", TOKEN = "sync.token";

export function syncPorts(d: { secrets: SecretsApi; scm: () => ScmApi; reviews: ReviewsApi; gitlabUrl: () => string; applied: () => void }): SyncPorts {
  return {
    password: { get: () => d.secrets.peek(KEY), set: (v) => d.secrets.set(KEY, v), delete: () => d.secrets.delete(KEY) },
    token: { get: () => d.secrets.peek(TOKEN), set: (v) => d.secrets.set(TOKEN, v), delete: () => d.secrets.delete(TOKEN) },
    // Chỉ gửi token cho đúng máy chủ của nền tảng đó.
    auth(url) {
      const host = (u: string) => { try { return new URL(u).host; } catch { return ""; } };
      const h = host(url);
      const platform = h === "github.com" ? "github" : h && h === host(d.gitlabUrl()) ? "gitlab" : null;
      return platform && url.startsWith("https://") ? d.scm().gitAuth(platform) : { secrets: [] };
    },
    busy: async () => (await d.reviews.listRuns({ status: "running", limit: 1 })).total + (await d.reviews.listRuns({ status: "queued", limit: 1 })).total > 0,
    applied: d.applied,
  };
}
