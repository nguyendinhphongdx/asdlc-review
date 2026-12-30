const INLINE_BUDGET = 200_000;

/**
 * File harness nào được chép nguyên văn vào prompt. Provider đọc được repo chỉ nhận file hướng dẫn (các file còn lại
 * AI tự mở); provider không đọc được repo nhận tất cả. Dùng chung cho dựng prompt và cho báo cáo hiện trên app.
 */
export function inlinedHarness<T extends { path: string; kind: string; content: string; offPath?: boolean; indexed?: boolean }>(files: T[], agentic: boolean): (T & { content: string })[] {
  if (!agentic) return files;
  const out: T[] = [];
  let budget = INLINE_BUDGET;
  // File gốc AGENTS/CLAUDE luôn chép (bối cảnh kiến trúc); file khác đã có trong danh sách luật hoặc ngoài phạm vi thì chỉ liệt kê.
  const root = /^(AGENTS|CLAUDE|GEMINI)\.md$/;
  for (const f of files.filter((x) => x.kind === "asdlc" || (x.kind === "instructions" && (root.test(x.path) || (!x.offPath && !x.indexed))))) {
    if (budget <= 0) break;
    const content = f.content.slice(0, budget);
    budget -= content.length;
    out.push({ ...f, content });
  }
  return out;
}
