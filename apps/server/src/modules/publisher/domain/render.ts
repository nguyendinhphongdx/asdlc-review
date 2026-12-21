import { SEVERITY_RANK, type Finding, type LeaderboardRow, type ReviewReport, type Severity } from "@mrd/contracts";
import { dict } from "./i18n.js";

export const SUMMARY_MARKER = "<!-- mr-dashboard:summary -->";
export const INLINE_MARKER = "<!-- mr-dashboard:finding -->";

type RF = ReviewReport["findings"][number];
const where = (f: Finding) => (f.file ? `\`${f.file}${f.lineStart ? `:${f.lineStart}` : ""}\`` : "");
const bar = (n: number) => `${"█".repeat(Math.round(n / 10))}${"░".repeat(10 - Math.round(n / 10))}`;
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const isActionable = (f: Finding) => f.kind === "issue" && f.confidence >= 0.4;

function findingBlock(f: RF, t: ReturnType<typeof dict>): string {
  const parts = [`**${f.title}**${f.ruleId ? ` · \`${f.ruleId}\`` : ""} ${where(f)}`.trim()];
  if (f.why) parts.push(`${t.why}: ${f.why}`);
  if (f.evidence) parts.push("```\n" + f.evidence + "\n```");
  if (f.suggestion) parts.push(`${t.suggestion}: ${f.suggestion}`);
  if (f.question) parts.push(`❓ ${f.question}`);
  if (f.confidence < 0.7) parts.push(`_(độ tin cậy ${Math.round(f.confidence * 100)}%)_`);
  return parts.join("\n\n");
}

/** Lấy tối đa `n` câu đầu (và không quá `max` ký tự); trả thêm cờ cho biết có bị cắt không. */
function lead(text: string, n: number, max: number): { text: string; cut: boolean } {
  const flat = text.replace(/\s+/g, " ").trim();
  let out = flat.split(/(?<=[.!?。])\s/).slice(0, n).join(" ");
  if (out.length > max) out = `${out.slice(0, max - 1).trimEnd()}…`;
  return { text: out, cut: out.length < flat.length };
}

/** Mỗi việc cần sửa trước: một dòng tiêu đề + một dòng gợi ý ngắn. */
function topLine(f: RF, i: number, t: ReturnType<typeof dict>): string {
  const head = `${i + 1}. ${t.severity[f.severity]!.split(" ")[0]} **${f.title}** ${where(f)}`.trim();
  const tip = f.suggestion ? lead(f.suggestion, 1, 140).text : "";
  // Hai dấu cách cuối dòng = xuống dòng cứng (giữ nguyên khi qua ô soạn của giao diện).
  return tip ? `${head}  \n   ↳ ${tip}` : head;
}

const TOP_FIX = 5;

/**
 * Comment tổng hợp: phần nhìn thấy ngay chỉ gồm điểm, tóm tắt 1–2 câu và vài việc cần sửa trước;
 * mọi chi tiết (điểm theo hạng mục, từng vấn đề, góp ý nhỏ, câu hỏi, điểm tốt) nằm trong các mục thu gọn.
 */
export function renderSummary(r: ReviewReport): string {
  const t = dict(r.language);
  const s = r.score;
  const issues = r.findings.filter(isActionable);
  const heavy = issues.filter((f) => SEVERITY_RANK[f.severity] >= SEVERITY_RANK.major).sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence);
  const light = issues.filter((f) => SEVERITY_RANK[f.severity] < SEVERITY_RANK.major);
  const questions = r.findings.filter((f) => f.question && (f.kind === "question" || f.kind === "issue"));
  const details = (summary: string, body: string[]) => ["<details>", `<summary>${summary}</summary>`, "", ...body, "", "</details>", ""];

  const out: string[] = [SUMMARY_MARKER, `## ${t.title}`, ""];
  out.push(`| ${t.score} | ${t.grade} | |`, "|:--:|:--:|:--|", `| **${s.total}/100** | **${s.grade}** | ${t.verdict[s.verdict]} |`, "");
  if (s.gates.length) out.push(`> ⚠️ **${t.gates}:** ${s.gates.map((g) => `${g.reason} (≤ ${g.cap})`).join("; ")}`, "");
  if (r.omittedFiles?.length) out.push(`> ℹ️ ${t.partial(r.omittedFiles.length)}: ${r.omittedFiles.slice(0, 10).map((f) => `\`${f}\``).join(", ")}${r.omittedFiles.length > 10 ? ", …" : ""}`, "");
  const sum = r.summary ? lead(r.summary, 2, 360) : null;
  if (sum) out.push(sum.text, "");

  // Việc cần sửa trước: chỉ vài mục nặng nhất, mỗi mục một–hai dòng.
  out.push(`### ${t.topFix}`);
  if (!heavy.length) out.push(t.none, "");
  else {
    out.push(...heavy.slice(0, TOP_FIX).map((f, i) => topLine(f, i, t)), "");
    if (heavy.length > TOP_FIX) out.push(`_${t.moreIssues(heavy.length - TOP_FIX)}_`, "");
  }
  const counts = (["blocker", "critical", "major", "minor", "nit"] as Severity[]).map((sev) => [sev, issues.filter((f) => f.severity === sev).length] as const).filter(([, n]) => n > 0);
  if (counts.length) out.push(`**${t.totals}:** ${counts.map(([sev, n]) => `${t.severity[sev]!.split(" ")[0]} ${n}`).join(" · ")}`, "");

  // Chi tiết thu gọn.
  if (sum?.cut || r.intent) out.push(...details(t.summary, [...(sum?.cut ? [r.summary!, ""] : []), ...(r.intent ? [`**${t.intent}:** ${r.intent}`] : [])]));
  out.push(...details(t.categories, [`| ${t.category} | ${t.score} | | ${t.weight} |`, "|:--|--:|:--|--:|", ...s.categories.map((c) => `| ${esc(c.name)} | ${c.score} | \`${bar(c.score)}\` | ${c.weight} |`)]));
  if (heavy.length) {
    const body: string[] = [];
    for (const sev of ["blocker", "critical", "major"] as Severity[]) {
      const group = heavy.filter((f) => f.severity === sev);
      if (!group.length) continue;
      body.push(`#### ${t.severity[sev]} (${group.length})`, "");
      group.forEach((f, i) => body.push(`${i + 1}. ${findingBlock(f, t).replace(/\n/g, "\n   ")}`, ""));
    }
    out.push(...details(`${t.allIssues} (${heavy.length})`, body));
  }
  if (light.length) out.push(...details(`${t.minor} (${light.length})`, light.map((f) => `- ${t.severity[f.severity]} ${f.title} ${where(f)}${f.suggestion ? ` — ${f.suggestion}` : ""}`)));
  if (questions.length) out.push(...details(`${t.questions} (${Math.min(questions.length, 8)})`, questions.slice(0, 8).map((f) => `- ${f.question} ${where(f)}`)));
  if (r.strengths.length) out.push(...details(t.strengths, r.strengths.slice(0, 5).map((x) => `- ${x}`)));

  out.push("---");
  out.push(`<sub>${t.stats}: ${r.stats.filesChanged} ${t.files}, +${r.stats.additions}/−${r.stats.deletions} · ${r.frameworkLabel} · ${r.provider} · ${r.stats.durationSec}s · commit \`${r.mr.headSha.slice(0, 8)}\``);
  if (r.harnessFiles.length) out.push(`<br>${t.harness}: ${r.harnessFiles.slice(0, 8).map((x) => `\`${x}\``).join(", ")}${r.harnessFiles.length > 8 ? ` +${r.harnessFiles.length - 8}` : ""}`);
  out.push(`<br>${t.rescore}${r.dashboardUrl ? ` · [${t.dashboard}](${r.dashboardUrl})` : ""} · ${t.footer}</sub>`);
  return out.join("\n");
}

export function selectInline(findings: RF[], minSeverity: Severity, max: number): RF[] {
  return findings
    .filter((f) => f.file && f.lineStart && isActionable(f) && SEVERITY_RANK[f.severity] >= SEVERITY_RANK[minSeverity])
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence)
    .slice(0, max);
}

export function renderInline(f: RF, language: string): string {
  const t = dict(language);
  return `${INLINE_MARKER}\n${t.severity[f.severity]} · ${findingBlock(f, t)}`;
}

export interface StatusView {
  total: number;
  grade: string;
  verdict: "approve" | "comment" | "request_changes";
  dashboardUrl?: string;
}

export function renderStatus(v: StatusView | null, language: string): string {
  const t = dict(language);
  if (!v) return t.noReview;
  return `**${t.status}** — ${v.total}/100 (${v.grade}) · ${t.verdict[v.verdict]}${v.dashboardUrl ? ` · [${t.dashboard}](${v.dashboardUrl})` : ""}`;
}

export function renderLeaderboard(rows: LeaderboardRow[], language: string): string {
  const t = dict(language);
  const lines = [`**${t.leaderboard}**`, "", `| ${t.rank} | ${t.member} | ${t.mrs} | ${t.avg} |`, "|--:|:--|--:|--:|"];
  rows.slice(0, 10).forEach((r, i) => lines.push(`| ${i + 1} | ${esc(r.name)} | ${r.mrCount} | ${r.avgFirstScore ?? "–"} |`));
  return lines.join("\n");
}
