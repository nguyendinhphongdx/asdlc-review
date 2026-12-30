import type { ChatStep, TokenUsage } from "./types.js";

/**
 * Đọc luồng sự kiện JSONL của `codex exec --json` cho chat: gom lời dẫn, lượt gọi tool, câu trả lời cuối và token.
 * Hàm thuần (không I/O) để test được bằng mẫu đầu ra thật.
 */
export interface CodexEventReader {
  /** Nạp một dòng stdout; trả true nếu danh sách bước vừa thay đổi. */
  feed(line: string): boolean;
  readonly steps: ChatStep[];
  /** Câu trả lời cuối (rỗng nếu chưa có). */
  readonly final: string;
  readonly tokens: TokenUsage | undefined;
  /** Lỗi do Codex báo trong luồng sự kiện (nếu có). */
  readonly error: string;
}

interface Item {
  id?: string;
  type?: string;
  text?: string;
  phase?: string;
  tool?: string;
  arguments?: unknown;
  result?: { content?: { text?: unknown }[] } | null;
  error?: { message?: unknown } | null;
  status?: string;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Một dòng `codex exec --json` → dòng nhật ký review: lệnh đã chạy (để biết AI mở file nào), lời dẫn, lỗi. */
export function codexActivity(line: string): { kind: "tool" | "ai"; message: string } | null {
  let ev: { type?: string; item?: Item & { command?: unknown }; message?: unknown };
  try { ev = JSON.parse(line); } catch { return null; }
  if (ev.type === "item.started" && ev.item?.type === "command_execution" && str(ev.item.command)) return { kind: "tool", message: `Chạy: ${str(ev.item.command)}` };
  if (ev.type === "item.completed" && ev.item?.type === "agent_message" && ev.item.text && ev.item.phase !== "final_answer" && !ev.item.text.trimStart().startsWith("{")) return { kind: "ai", message: `AI: ${ev.item.text.replace(/\s+/g, " ").slice(0, 240)}` };
  if (ev.type === "error" && str(ev.message)) return { kind: "ai", message: str(ev.message).slice(0, 240) };
  return null;
}

export function createCodexEventReader(): CodexEventReader {
  const steps: ChatStep[] = [];
  const byId = new Map<string, Extract<ChatStep, { kind: "tool" }>>();
  let final = "";
  let last = "";
  let tokens: TokenUsage | undefined;
  let error = "";

  return {
    steps,
    get final() { return final || last; },
    get tokens() { return tokens; },
    get error() { return error; },
    feed(line) {
      let ev: { type?: string; item?: Item; usage?: Record<string, unknown>; message?: unknown; error?: { message?: unknown } };
      try { ev = JSON.parse(line); } catch { return false; }
      const it = ev.item;
      if (ev.type === "turn.completed" && ev.usage) {
        const n = (k: string) => (typeof ev.usage![k] === "number" ? (ev.usage![k] as number) : 0);
        // `input_tokens` của Codex đã gồm phần cache đọc: tách ra để khớp cách tính của các provider khác.
        const cached = n("cached_input_tokens");
        tokens = { inputTokens: Math.max(0, n("input_tokens") - cached), outputTokens: n("output_tokens"), cacheReadTokens: cached, cacheWriteTokens: n("cache_write_input_tokens") };
        return false;
      }
      if (ev.type === "error" || ev.type === "turn.failed") { error = str(ev.message) || str(ev.error?.message) || error; return false; }
      if (!it) return false;
      if (ev.type === "item.completed" && it.type === "agent_message" && it.text) {
        last = it.text;
        if (it.phase === "final_answer") { final = it.text; return false; }
        steps.push({ kind: "thinking", text: it.text });
        return true;
      }
      if (it.type !== "mcp_tool_call" || !it.id) return false;
      if (ev.type === "item.started") {
        const args = it.arguments && typeof it.arguments === "object" ? (it.arguments as Record<string, unknown>) : {};
        const st: Extract<ChatStep, { kind: "tool" }> = { kind: "tool", id: it.id, name: str(it.tool), input: args };
        byId.set(it.id, st); steps.push(st);
        return true;
      }
      if (ev.type === "item.completed") {
        const st = byId.get(it.id);
        if (!st) return false;
        const out = (it.result?.content ?? []).map((c) => str(c.text)).filter(Boolean).join("\n");
        const err = str(it.error?.message);
        st.output = (err || out).slice(0, 4000);
        st.error = Boolean(err) || it.status === "failed";
        return true;
      }
      return false;
    },
  };
}
