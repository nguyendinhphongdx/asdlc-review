import { SEVERITY_RANK, type Finding, type LeaderboardRow, type ReviewReport, type Severity } from "@mrd/contracts";
import { dict } from "./i18n.js";

export const SUMMARY_MARKER = "<!-- mr-dashboard:summary -->";
export const INLINE_MARKER = "<!-- mr-dashboard:finding -->";

type RF = ReviewReport["findings"][number];
const where = (f: Finding) => (f.file ? `\`${f.file}${f.lineStart ? `:${f.lineStart}` : ""}\`` : "");
const bar = (n: number) => `${"█".repeat(Math.round(n / 10))}${"░".repeat(10 - Math.round(n / 10))}`;
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const isActionable = (f: Finding) => f.kind === "issue" && f.confidence >= 0.4;

/** Rào code dài hơn mọi chuỗi ``` nằm trong đoạn code, để nội dung repo không thoát ra ngoài khối. */
function code(snippet: string, file: string | null | undefined): string {
  const longest = Math.max(2, ...(snippet.match(/`+/g) ?? []).map((x) => x.length));
  const fence = "`".repeat(longest + 1);
  const lang = /\.([a-z0-9]{1,6})$/i.exec(file ?? "")?.[1]?.toLowerCase() ?? "";
  return `${fence}${lang}\n${snippet}\n${fence}`;
}

/** Link tới đúng dòng ở commit đã review (suy từ link MR); không suy được thì chỉ ghi đường dẫn. */
function place(f: Finding, mr: ReviewReport["mr"]): string {
  if (!f.file) return "";
  const label = `\`${f.file}${f.lineStart ? `:${f.lineStart}` : ""}\``;
  const m = /^(https?:\/\/.+?)(\/-\/merge_requests\/\d+|\/pull\/\d+)/.exec(mr.webUrl);
  if (!m) return label;
  const gitlab = m[2]!.startsWith("/-/");
  const end = f.lineStart && f.lineEnd && f.lineEnd > f.lineStart ? `-${gitlab ? "" : "L"}${f.lineEnd}` : "";
  const path = f.file.split("/").map(encodeURIComponent).join("/");
  return `[${label}](${m[1]}${gitlab ? "/-" : ""}/blob/${mr.headSha}/${path}${f.lineStart ? `#L${f.lineStart}${end}` : ""})`;
}

/** Ghép các câu rời của AI thành một đoạn, câu nào thiếu dấu chấm thì thêm. */
const sentences = (...parts: (string | null | undefined)[]) =>
  parts.map((p) => p?.trim()).filter(Boolean).map((p) => (/[.!?。:…][`)"']*$/.test(p!) ? p : `${p}.`)).join(" ");

/** Vấn đề là gì; chưa chắc thì nói ngay từ đầu chứ không chêm ở cuối. */
const problem = (f: RF, t: ReturnType<typeof dict>) => (f.confidence < 0.7 && f.why ? `${t.unsure} ${sentences(f.why)}` : sentences(f.why));

const proof = (f: RF) => (f.evidence ? code(f.evidence, f.file) : "");
const advice = (f: RF, t: ReturnType<typeof dict>) => (f.suggestion?.trim() ? `${t.suggest} ${sentences(f.suggestion)}` : "");
const ask = (f: RF) => f.question?.trim() ?? "";

/** Mức độ ghi ngay trước tiêu đề của lỗi nặng, để nhìn là biết lỗi nào chặn merge. */
const isHeavy = (f: Finding) => SEVERITY_RANK[f.severity] >= SEVERITY_RANK.major;
const title = (f: RF) => (isHeavy(f) ? `[${f.severity[0]!.toUpperCase()}${f.severity.slice(1)}] ${f.title}` : f.title);
/** Đếm lỗi nặng theo mức, vd. "1 blocker, 4 major"; không có blocker thì nói rõ. */
function mix(heavy: RF[], t: ReturnType<typeof dict>): string {
  const count = (s: Severity) => heavy.filter((f) => f.severity === s).length;
  const parts = (["blocker", "critical", "major"] as const).filter((s) => count(s)).map((s) => `${count(s)} ${s}`);
  return [...parts, ...(count("blocker") ? [] : [t.noBlocker])].join(", ");
}

/** GitHub từ chối comment quá 65.536 ký tự; chừa chỗ cho phần người dùng viết thêm. */
const MAX_LENGTH = 60_000;

/**
 * Comment tổng hợp, viết như một người review: nhận định, rồi từng vấn đề kèm vị trí, lý do, code dẫn chứng
 * và đề xuất, cuối cùng mời tác giả phản biện. Điểm số và thống kê chỉ hiện trong app.
 */
export function renderSummary(r: ReviewReport): string {
  const t = dict(r.language);
  const bySeverity = (a: RF, b: RF) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence;
  const issues = r.findings.filter(isActionable).sort(bySeverity);
  const heavy = issues.filter(isHeavy);
  const light = issues.filter((f) => !isHeavy(f));
  const questions = r.findings.filter((f) => f.kind === "question" && f.question);
  const details = (summary: string, lines: string[]) => ["<details>", `<summary>${summary}</summary>`, "", ...lines, "</details>", ""];
  const heading = (f: RF, n: number) => `**${n}. ${title(f)}**${f.file ? ` · ${place(f, r.mr)}` : ""}`;
  const block = (lines: string[]) => lines.filter(Boolean).flatMap((x) => [x, ""]);

  /** `compact`: góp ý nhỏ rút còn một dòng, chỉ dùng khi comment đầy đủ vượt giới hạn của nền tảng. */
  const build = (compact: boolean) => {
    const out: string[] = [SUMMARY_MARKER];
    if (r.summary.trim()) out.push(r.summary.trim(), "");
    out.push(t.reviewed(r.mr.headSha.slice(0, 8)), "");
    if (r.needsHuman?.length) out.push(t.needsHuman(r.needsHuman), "");
    if (r.omittedFiles?.length) out.push(`${t.partial(r.omittedFiles.length)}: ${r.omittedFiles.slice(0, 10).map((f) => `\`${f}\``).join(", ")}${r.omittedFiles.length > 10 ? ", …" : ""}`, "");

    if (!heavy.length) out.push(light.length ? t.onlyMinor : t.clean, "");
    else out.push(t.fixFirst(heavy.length, r.score.verdict === "request_changes", mix(heavy, t)), "", ...heavy.flatMap((f, i) => block([heading(f, i + 1), problem(f, t), proof(f), advice(f, t), ask(f)])));

    if (light.length) {
      out.push(t.minor(light.length), "");
      if (compact) out.push(...light.map((f) => `- ${f.title}${f.file ? ` (${place(f, r.mr)})` : ""}`), "");
      else {
        out.push(...light.flatMap((f, i) => block([heading(f, heavy.length + i + 1), problem(f, t), advice(f, t), ask(f)])));
        const code = light.map((f, i) => ({ f, n: heavy.length + i + 1 })).filter((x) => x.f.evidence);
        if (code.length) out.push(...details(t.proof, code.flatMap(({ f, n }) => block([heading(f, n), proof(f)]))));
      }
    }
    if (questions.length) out.push(t.questions, "", ...questions.map((f) => `- ${f.question}${f.file ? ` (${place(f, r.mr)})` : ""}`), "");
    if (r.strengths.length) out.push(t.strengths, "", ...r.strengths.slice(0, 3).map((x) => `- ${x}`), "");
    if (issues.length || questions.length) out.push(t.pushback, "");
    out.push(`<sub>${t.signature}${r.dashboardUrl ? ` · [${t.dashboard}](${r.dashboardUrl})` : ""}</sub>`);
    return out.join("\n");
  };

  const full = build(false);
  return full.length > MAX_LENGTH ? build(true) : full;
}

export function selectInline(findings: RF[], minSeverity: Severity, max: number): RF[] {
  return findings
    .filter((f) => f.file && f.lineStart && isActionable(f) && SEVERITY_RANK[f.severity] >= SEVERITY_RANK[minSeverity])
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence)
    .slice(0, max);
}

export function renderInline(f: RF, language: string): string {
  const t = dict(language);
  return [`${INLINE_MARKER}\n**${title(f)}**`, problem(f, t), proof(f), advice(f, t), ask(f), `<sub>${t.signature}</sub>`].filter(Boolean).join("\n\n");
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
