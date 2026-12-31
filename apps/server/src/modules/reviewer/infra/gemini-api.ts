import { ModuleError } from "../../../kernel/errors.js";
import type { Provider, ProviderDescriptor } from "../domain/types.js";

export interface GeminiApiOptions {
  /** Đọc mỗi lần gọi: khoá có thể được nhập/đổi trên giao diện khi app đang chạy. */
  apiKey: () => string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  /** Chỉ để test. */
  fetchImpl?: typeof fetch;
  /** Thời gian chờ giữa các lần thử lại lỗi thoáng qua (429 tạm thời, 5xx, mạng). Mặc định 2s rồi 6s. */
  retryDelaysMs?: number[];
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; cachedContentTokenCount?: number };
  error?: { code?: number; message?: string; status?: string };
}

export const geminiApiDescriptor: ProviderDescriptor = {
  id: "gemini-api", label: "Gemini API (Google cloud)", kind: "cloud",
  capabilities: { review: true, chat: true, repoAccess: false, shell: false, chatTools: false, images: false },
  auth: { type: "apiKey", optional: false, keyId: "gemini", envName: "GEMINI_API_KEY", note: "Lấy ở Google AI Studio." },
  models: [
    { value: "gemini-4-carbon", label: "Gemini 4 Carbon (mạnh nhất, suy luận)" },
    { value: "gemini-4-neon", label: "Gemini 4 Neon (Pro, nhanh)" },
    { value: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen (Flash)" },
    { value: "gemini-3.8-flash", label: "Gemini 3.8 Flash (ổn định)" },
    { value: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (rẻ nhất)" },
  ],
};

/** Hết hạn mức theo tháng/ngày hoặc chưa bật thanh toán: đợi cũng không hết, không thử lại. */
const QUOTA_FOREVER = /spending cap|billing|per day|daily|PerDay|exceeded your current quota/i;
const TRANSIENT_STATUS = new Set([500, 502, 503, 504]);
/** Lý do kết thúc khiến phản hồi rỗng nhưng thường qua được khi gọi lại. */
const RETRY_FINISH = /MALFORMED|OTHER|UNEXPECTED/i;
const MAX_OUT = 65_536;
const MAX_OUT_SAFE = 32_768;

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason); }, { once: true });
});

/** Google Gemini API (cloud, generateContent). Không có công cụ đọc repo: diff và harness nằm sẵn trong prompt. */
export function geminiApiProvider(o: GeminiApiOptions): Provider {
  const doFetch = o.fetchImpl ?? fetch;
  const delays = o.retryDelaysMs ?? [2000, 6000];
  /** Điều chỉnh đã học được cho từng model khi API từ chối (không gửi lại thứ bị từ chối ở các lượt sau). */
  const learned = new Map<string, { schema: boolean; maxOut: number }>();

  /** Một lượt generateContent: `json` bật chế độ trả JSON (review); tắt cho chat văn bản tự do. */
  const generate = async ({ model, system, user, json, schema, signal }: { model?: string | undefined; system: string; user: string; json: boolean; schema?: object | undefined; signal?: AbortSignal | undefined }) => {
    const mdl = model || o.model;
    const key = o.apiKey();
    if (!key) throw new ModuleError("reviewer", "not_configured", "Chưa có Gemini API key (Cài đặt → Review → ô Gemini API key, hoặc biến GEMINI_API_KEY)");
    if (!mdl) throw new ModuleError("reviewer", "not_configured", "Chưa chọn model Gemini (Cài đặt → Review)");
    const cfg = learned.get(mdl) ?? { schema: true, maxOut: MAX_OUT };
    learned.set(mdl, cfg);

    /** Gửi một yêu cầu, tự thử lại lỗi thoáng qua. Trả về phản hồi HTTP đã đọc (kể cả lỗi không thử lại được). */
    const post = async (body: unknown) => {
      for (let i = 0; ; i++) {
        const sig = signal ? AbortSignal.any([AbortSignal.timeout(o.timeoutMs), signal]) : AbortSignal.timeout(o.timeoutMs);
        let res: Response;
        try {
          // Khoá đặt ở header, không đưa vào URL để khỏi lọt vào log.
          res = await doFetch(`${o.baseUrl.replace(/\/$/, "")}/models/${encodeURIComponent(mdl)}:generateContent`, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body), signal: sig });
        } catch (err) {
          if (signal?.aborted) throw err; // người dùng dừng
          if ((err as Error).name === "TimeoutError") throw new ModuleError("reviewer", "timeout", `Gemini không phản hồi trong ${Math.round(o.timeoutMs / 1000)}s`);
          if (i < delays.length) { await sleep(delays[i]!, signal); continue; }
          throw new ModuleError("reviewer", "upstream_error", `Không gọi được Gemini API: ${String((err as Error).message ?? err).slice(0, 200)}`);
        }
        const raw = await res.text();
        let data: GeminiResponse = {};
        try { data = JSON.parse(raw) as GeminiResponse; } catch { /* xử lý bên dưới */ }
        if (res.ok) return { ok: true as const, data };
        const msg = data.error?.message ?? raw.slice(0, 300);
        const transient = TRANSIENT_STATUS.has(res.status) || (res.status === 429 && !QUOTA_FOREVER.test(msg));
        if (transient && i < delays.length) { await sleep(delays[i]!, signal); continue; }
        return { ok: false as const, status: res.status, msg };
      }
    };

    const buildBody = () => ({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      // Mặc định Gemini cắt ở ~8K token, không đủ cho review dài nên JSON bị cụt.
      generationConfig: { ...(json ? { responseMimeType: "application/json", ...(schema && cfg.schema ? { responseJsonSchema: schema } : {}) } : {}), maxOutputTokens: cfg.maxOut },
    });

    for (let empty = 0; ; empty++) {
      let r = await post(buildBody());
      // API từ chối schema hoặc giới hạn đầu ra: bỏ phần đó (nhớ cho các lượt sau) rồi gửi lại.
      for (let fix = 0; !r.ok && r.status === 400 && fix < 2; fix++) {
        if (json && schema && cfg.schema && /schema|response_?json|unknown name|invalid json payload/i.test(r.msg) && !/api key/i.test(r.msg)) cfg.schema = false;
        else if (cfg.maxOut > MAX_OUT_SAFE && /max.?output.?tokens/i.test(r.msg)) cfg.maxOut = MAX_OUT_SAFE;
        else break;
        r = await post(buildBody());
      }
      if (!r.ok) {
        const hint = r.status === 429 ? (QUOTA_FOREVER.test(r.msg) ? " (hết hạn mức/chưa bật thanh toán: vào Google AI Studio kiểm tra gói và chi tiêu)" : " (quá nhiều yêu cầu: thử lại sau hoặc đổi model/gói)") : r.status === 400 && /api key/i.test(r.msg) ? " (API key không hợp lệ)" : r.status === 403 ? " (key không có quyền dùng model này)" : "";
        throw new ModuleError("reviewer", "upstream_error", `Gemini API → ${r.status}: ${r.msg.slice(0, 400)}${hint}`);
      }
      const data = r.data;
      if (data.promptFeedback?.blockReason) throw new ModuleError("reviewer", "upstream_error", `Gemini từ chối prompt (${data.promptFeedback.blockReason})`);
      const cand = data.candidates?.[0];
      const text = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
      if (!text.trim()) {
        // Phản hồi rỗng do model tự lỗi (MALFORMED…/OTHER) thường qua được khi gọi lại.
        if (empty < 1 && cand?.finishReason && RETRY_FINISH.test(cand.finishReason)) continue;
        throw new ModuleError("reviewer", "upstream_error", `Gemini trả về rỗng${cand?.finishReason ? ` (finishReason: ${cand.finishReason})` : ""}`);
      }
      // JSON bị cắt giữa chừng (chạm giới hạn đầu ra): gọi lại cùng prompt cũng vẫn cụt, nên báo rõ thay vì để lỗi JSON khó hiểu.
      if (json && cand?.finishReason === "MAX_TOKENS") throw new ModuleError("reviewer", "upstream_error", "Phản hồi của Gemini bị cắt vì chạm giới hạn đầu ra (MAX_TOKENS). MR quá lớn cho một lượt: giảm ngân sách diff ở Cài đặt, hoặc chọn model có giới hạn đầu ra lớn hơn.");
      const u = data.usageMetadata;
      // Token suy luận tính vào đầu ra; phần prompt lấy từ cache tách riêng khỏi đầu vào.
      const tokens = u ? { inputTokens: Math.max(0, (u.promptTokenCount ?? 0) - (u.cachedContentTokenCount ?? 0)), outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), cacheReadTokens: u.cachedContentTokenCount ?? 0, cacheWriteTokens: 0 } : undefined;
      return { text, model: mdl, costUsd: null, ...(tokens ? { tokens } : {}) };
    }
  };
  return {
    descriptor: geminiApiDescriptor,
    run: (i) => generate({ ...i, json: true }),
    /** Chat: trả lời từ ngữ cảnh trong prompt, không công cụ đọc repo, không ảnh. */
    async ask(i) {
      const out = await generate({ ...i, json: false });
      return { text: out.text, costUsd: null, ...(out.tokens ? { tokens: out.tokens } : {}) };
    },
  };
}
