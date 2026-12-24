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

/** Code dẫn chứng rồi tới cách sửa. */
const fix = (f: RF) => [f.evidence ? code(f.evidence, f.file) : "", sentences(f.suggestion), f.question?.trim() ?? ""].filter(Boolean);

/** Lấy tối đa `n` câu đầu và không quá `max` ký tự. */
function lead(text: string, n: number, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const out = flat.split(/(?<=[.!?。])\s/).slice(0, n).join(" ");
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out;
}

const TOP_FIX = 5;

/**
 * Comment tổng hợp, viết như một người review: vài câu nhận xét, những chỗ nên sửa trước (kèm link tới dòng),
 * phần giải thích và code dẫn chứng thu gọn. Điểm số và thống kê chỉ hiện trong app.
 */
export function renderSummary(r: ReviewReport): string {
  const t = dict(r.language);
  const issues = r.findings.filter(isActionable).sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence);
  const heavy = issues.filter((f) => SEVERITY_RANK[f.severity] >= SEVERITY_RANK.major);
  const light = issues.filter((f) => SEVERITY_RANK[f.severity] < SEVERITY_RANK.major);
  const top = heavy.slice(0, TOP_FIX);
  const questions = r.findings.filter((f) => f.kind === "question" && f.question);
  const details = (summary: string, lines: string[]) => ["<details>", `<summary>${summary}</summary>`, "", ...lines, "</details>", ""];
  const oneLine = (f: RF) => `- ${f.title}${f.file ? ` (${place(f, r.mr)})` : ""}`;

  const out: string[] = [SUMMARY_MARKER];
  const opening = r.summary ? lead(r.summary, 2, 360) : "";
  if (opening) out.push(opening, "");
  if (r.omittedFiles?.length) out.push(`${t.partial(r.omittedFiles.length)}: ${r.omittedFiles.slice(0, 10).map((f) => `\`${f}\``).join(", ")}${r.omittedFiles.length > 10 ? ", …" : ""}`, "");

  if (!heavy.length) out.push(light.length ? t.onlyMinor : t.clean, "");
  else {
    out.push(t.fixFirst(top.length, r.score.verdict === "request_changes"), "");
    // Hai dấu cách cuối dòng = xuống dòng cứng (giữ nguyên khi qua ô soạn của giao diện).
    out.push(...top.map((f, i) => [`${i + 1}. **${f.title}**${f.file ? ` · ${place(f, r.mr)}` : ""}`, problem(f, t)].filter(Boolean).join("  \n   ")), "");
    const proof = top.map((f, i) => ({ f, i, lines: fix(f) })).filter((x) => x.lines.length);
    if (proof.length) out.push(...details(t.proof, proof.flatMap(({ f, i, lines }) => [`**${i + 1}. ${f.title}**`, "", ...lines.flatMap((x) => [x, ""])])));
  }
  const rest = [...heavy.slice(TOP_FIX), ...light];
  if (rest.length) out.push(...details(t.more(rest.length), [...rest.map(oneLine), ""]));
  if (questions.length) out.push(t.questions, "", ...questions.slice(0, 3).map((f) => `- ${f.question}${f.file ? ` (${place(f, r.mr)})` : ""}`), "");
  out.push(`<sub>${t.signature}${r.dashboardUrl ? ` · [${t.dashboard}](${r.dashboardUrl})` : ""}</sub>`);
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
  return [`${INLINE_MARKER}\n**${f.title}**`, problem(f, t), ...fix(f), `<sub>${t.signature}</sub>`].filter(Boolean).join("\n\n");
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
