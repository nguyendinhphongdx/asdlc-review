import { ModuleError } from "../../kernel/errors.js";
import type { GitSource, GoldenCase } from "../../modules/evaluation/index.js";
import type { MrInfo, ScmApi } from "../../modules/scm/index.js";

const PLATFORM = "gitlab";
const IID = 1;
const OPENED_AT = new Date("2026-01-05T09:00:00Z");

/** Nền tảng git giả cho bộ đo: trả MR đã đăng ký, mọi thao tác ghi ra ngoài đều bị từ chối. */
export function createOfflineScm() {
  const mrs = new Map<string, MrInfo>();
  const unsupported = (what: string) => async (): Promise<never> => {
    throw new ModuleError("app", "invalid_input", `Bộ đo chạy offline, không được ${what}`);
  };
  const scm: ScmApi = {
    isConfigured: () => true,
    parseUrl: () => null,
    parseProjectUrl: () => null,
    async getMergeRequest(_platform, projectPath) {
      const mr = mrs.get(projectPath);
      if (!mr) throw new ModuleError("app", "not_found", `Chưa đăng ký MR cho ${projectPath}`);
      return mr;
    },
    listOpen: async () => [],
    upsertSummaryNote: unsupported("đăng comment"),
    postInline: unsupported("đăng comment"),
    reply: unsupported("đăng comment"),
    replyThread: unsupported("đăng comment"),
    listDiscussion: async () => ({ notes: [], commits: [] }),
    mergeMergeRequest: unsupported("merge"),
    closeMergeRequest: unsupported("đóng MR"),
    getDiffs: async () => [],
    gitAuth: () => ({ secrets: [] }),
    userAvatar: async () => null,
    verifyWebhook: () => false,
    webhookConfigured: () => false,
    parseWebhook: () => null,
    testConnection: unsupported("gọi nền tảng git"),
    checkProject: unsupported("gọi nền tảng git"),
    searchProjects: async () => [],
    listMrs: async () => [],
    createWebhook: unsupported("tạo webhook"),
  };
  return {
    scm,
    /** Đăng ký MR của case. `projectPath` phải trung tính: nó nằm trong prompt, lộ tên case là lộ đáp án. */
    register(projectPath: string, c: GoldenCase, src: GitSource) {
      const webUrl = `https://git.example.com/${projectPath}`;
      mrs.set(projectPath, {
        platform: PLATFORM, projectPath, projectId: projectPath, projectWebUrl: webUrl, defaultBranch: src.targetBranch, cloneUrl: src.cloneUrl,
        iid: IID, title: c.mr.title, description: c.mr.description, webUrl: `${webUrl}/-/merge_requests/${IID}`, sourceBranch: c.mr.sourceBranch, targetBranch: src.targetBranch,
        authorUsername: "dev", authorName: "Dev", state: "opened", draft: false, createdAt: OPENED_AT, mergedAt: null, closedAt: null,
        headSha: src.headSha, baseSha: src.baseSha, startSha: src.baseSha, headRef: src.headRef, commits: 1, pipeline: "passed", fromFork: false,
      });
      return { platform: PLATFORM, projectPath, iid: IID } as const;
    },
  };
}
