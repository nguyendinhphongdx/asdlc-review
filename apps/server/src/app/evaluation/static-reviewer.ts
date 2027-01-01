import { createReviewerModule, type ReviewerApi } from "../../modules/reviewer/index.js";

const USAGE = { provider: "static-only", model: "", costUsd: 0, durationMs: 0 };

/** Reviewer không gọi AI: đo riêng phần phân tích tĩnh và kiểm bộ đo mà không tốn tiền. */
export function createStaticReviewer(): ReviewerApi {
  const real = createReviewerModule({
    claude: { bin: "", model: "", maxBudgetUsd: 0 }, codex: { bin: "", model: "" }, gemini: { baseUrl: "", model: "" }, openai: { baseUrl: "", model: "" },
    apiKeyFor: () => "", timeoutMs: 1,
  });
  return {
    ...real,
    openShared: async () => null,
    review: async () => ({ blocks: [], review: { summary: "", intent: "", findings: [], strengths: [], harnessUsed: [], checks: [], overview: [], blocks: [], behavior: null }, usage: USAGE }),
    extractRules: async () => ({ rules: [], usage: USAGE }),
    answerThreads: async () => ({ replies: [], usage: USAGE }),
    understand: async () => ({ text: "", usage: USAGE }),
    assessDesign: async () => ({ design: { verdict: "accept", summary: "", concerns: [], focus: [], splitSuggestion: "" }, usage: USAGE }),
  };
}
