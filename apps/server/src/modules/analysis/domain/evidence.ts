/**
 * Đối chiếu đoạn trích AI đưa ra với file thật. Đoạn code đăng lên MR luôn được cắt từ file, không lấy chữ AI gõ lại;
 * trích dẫn không tìm thấy trong file là dấu hiệu finding bịa.
 */
export interface Anchor {
  /** false = AI có trích dẫn nhưng không dòng nào có trong file. */
  found: boolean;
  lineStart: number | null;
  lineEnd: number | null;
  /** Code cắt từ file (đã bỏ thụt lề chung, che chuỗi bí mật); null = không có gì để trích. */
  snippet: string | null;
}

const MAX_LINES = 6;
const MAX_WIDTH = 160;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Các dòng trích có đủ chữ để nhận dạng (bỏ rào ```, số dòng đầu dòng, dòng chỉ có dấu ngoặc). */
const quoteLines = (evidence: string) =>
  evidence.split(/\r?\n/).filter((l) => !/^\s*`{3,}/.test(l)).map((l) => squash(l.replace(/^\s*\d+\s*[:|]\s?/, "").replace(/^`|`$/g, ""))).filter((l) => l.length >= 8);

/** Comment được đăng ra ngoài: không chép lại giá trị trông như bí mật. */
const redact = (line: string) =>
  /(secret|token|passw(or)?d|api[_-]?key|private[_-]?key|credential|authorization)/i.test(line)
    ? line.replace(/(["'`])(?:(?!\1)[^\s]){8,}\1/g, "$1***$1").replace(/([=:]\s*)[A-Za-z0-9+/_\-.]{20,}\s*$/, "$1***")
    : line;

export function anchorEvidence(content: string, input: { evidence?: string | null; lineStart?: number | null; lineEnd?: number | null }): Anchor {
  const lines = content.split(/\r?\n/);
  const flat = lines.map(squash);
  const hint = input.lineStart && input.lineStart <= lines.length ? input.lineStart : null;
  const quotes = quoteLines(input.evidence ?? "");
  let start = hint;
  let length = hint ? Math.max(1, (input.lineEnd ?? hint) - hint + 1) : 0;
  if (quotes.length) {
    let best: number | null = null;
    for (const q of quotes) {
      const hits = flat.flatMap((l, i) => (l.includes(q) || (l.length >= 12 && q.includes(l)) ? [i + 1] : []));
      if (hits.length) { best = hits.reduce((a, b) => (Math.abs(b - (hint ?? b)) < Math.abs(a - (hint ?? a)) ? b : a)); break; }
    }
    if (best === null) return { found: false, lineStart: hint, lineEnd: hint, snippet: null };
    start = best;
    length = quotes.length;
  }
  if (!start) return { found: true, lineStart: null, lineEnd: null, snippet: null };
  const end = Math.min(lines.length, start + Math.min(length, MAX_LINES) - 1);
  const block = lines.slice(start - 1, end);
  const indent = Math.min(...block.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length), 80);
  const snippet = block.map((l) => redact(l.slice(indent).trimEnd())).map((l) => (l.length > MAX_WIDTH ? `${l.slice(0, MAX_WIDTH - 1)}…` : l)).join("\n");
  return { found: true, lineStart: start, lineEnd: end, snippet: snippet.trim() ? snippet : null };
}
