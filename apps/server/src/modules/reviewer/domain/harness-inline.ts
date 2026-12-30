const INLINE_BUDGET = 200_000;

/**
 * File harness nào được chép nguyên văn vào prompt. Provider đọc được repo chỉ nhận file hướng dẫn (các file còn lại
 * AI tự mở); provider không đọc được repo nhận tất cả. Dùng chung cho dựng prompt và cho báo cáo hiện trên app.
 */
export function inlinedHarness<T extends { kind: string; content: string }>(files: T[], agentic: boolean): (T & { content: string })[] {
  if (!agentic) return files;
  const out: T[] = [];
  let budget = INLINE_BUDGET;
  for (const f of files.filter((x) => x.kind === "asdlc" || x.kind === "instructions")) {
    if (budget <= 0) break;
    const content = f.content.slice(0, budget);
    budget -= content.length;
    out.push({ ...f, content });
  }
  return out;
}
