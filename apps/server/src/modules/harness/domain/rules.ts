import { createHash } from "node:crypto";
import { minimatch } from "minimatch";

export interface RepoRule {
  /** Băm nội dung luật: ổn định giữa các lần rút, dùng để tắt/bật và đánh id khi review. */
  key: string;
  text: string;
  level: "must" | "should";
  /** Glob đường dẫn luật áp dụng; rỗng = mọi file. */
  scope: string[];
  line: number | null;
}

export const contentHash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

/** Chuẩn hoá luật AI rút ra: bỏ trùng, giới hạn độ dài; file nằm trong thư mục con mà không nêu phạm vi thì chỉ áp cho thư mục đó. */
export function toRules(path: string, raw: { text: string; level?: string; scope?: string[]; line?: number | null }[]): RepoRule[] {
  const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  const nested = dir && /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$/.test(path) && !dir.startsWith(".");
  const out = new Map<string, RepoRule>();
  for (const r of raw.slice(0, 80)) {
    const text = r.text.replace(/\s+/g, " ").trim().slice(0, 400);
    if (text.length < 8) continue;
    const scope = (r.scope ?? []).map((s) => s.trim().replace(/^\.?\//, "")).filter((s) => s && s !== "**" && s !== "**/*").slice(0, 8);
    const key = contentHash(text.toLowerCase()).slice(0, 8);
    out.set(key, { key, text, level: r.level === "should" ? "should" : "must", scope: scope.length ? scope : nested ? [`${dir}/**`] : [], line: r.line ?? null });
  }
  return [...out.values()];
}

export const appliesTo = (rule: RepoRule, changed: string[]) =>
  !rule.scope.length || changed.some((f) => rule.scope.some((g) => minimatch(f, g, { dot: true }) || f.startsWith(`${g.replace(/\/+$/, "")}/`)));
