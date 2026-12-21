import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { geminiApiProvider } from "../infra/gemini-api.js";

type Call = { url: string; headers: Record<string, string>; body: { systemInstruction: { parts: { text: string }[] }; contents: { parts: { text: string }[] }[]; generationConfig: Record<string, unknown> } };
const fake = (status: number, payload: unknown, calls: Call[] = []): typeof fetch =>
  (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return new Response(typeof payload === "string" ? payload : JSON.stringify(payload), { status });
  }) as unknown as typeof fetch;
const make = (f: typeof fetch, key = "AIza-test-key", retryDelaysMs: number[] = [0, 0]) => geminiApiProvider({ apiKey: () => key, baseUrl: "https://g.test/v1beta/", model: "gemini-2.5-pro", timeoutMs: 5000, fetchImpl: f, retryDelaysMs });
/** Trả lần lượt các phản hồi đã định sẵn (status, payload); ghi lại body từng lần gọi. */
const seq = (steps: [number, unknown][], calls: Call[] = []): typeof fetch => { let i = 0; return (async (url: string, init: RequestInit) => { calls.push({ url: String(url), headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) }); const [status, payload] = steps[Math.min(i++, steps.length - 1)]!; return new Response(JSON.stringify(payload), { status }); }) as unknown as typeof fetch; };
const ok = (text: string, extra: Record<string, unknown> = {}) => ({ candidates: [{ content: { parts: [{ text }] }, ...extra }] });
const input = { system: "SYS", user: "USR", workdir: "." };

describe("gemini-api provider", () => {
  it("ask (chat): văn bản tự do, không ép JSON mode", async () => {
    const calls: Call[] = [];
    const out = await make(fake(200, { candidates: [{ content: { parts: [{ text: "xin chào" }] } }] }, calls)).ask!({ model: "gemini-3.5-flash", system: "SYS", user: "USR", workdir: "." });
    assert.equal(out.text, "xin chào");
    assert.equal(calls[0]!.body.generationConfig.responseMimeType, undefined);
  });
  it("gọi generateContent: khoá ở header (không ở URL), system/user đúng chỗ, JSON mode + đủ token", async () => {
    const calls: Call[] = [];
    const out = await make(fake(200, { candidates: [{ content: { parts: [{ text: '{"summary":' }, { text: '"ok"}' }] } }] }, calls)).run({ ...input, model: "gemini-2.5-flash" });
    assert.equal(out.text, '{"summary":"ok"}');
    assert.equal(out.model, "gemini-2.5-flash");
    assert.equal(out.costUsd, null);
    const c = calls[0]!;
    assert.equal(c.url, "https://g.test/v1beta/models/gemini-2.5-flash:generateContent");
    assert.ok(!c.url.includes("AIza"), "khoá không được nằm trong URL");
    assert.equal(c.headers["x-goog-api-key"], "AIza-test-key");
    assert.equal(c.body.systemInstruction.parts[0]!.text, "SYS");
    assert.equal(c.body.contents[0]!.parts[0]!.text, "USR");
    assert.equal(c.body.generationConfig.responseMimeType, "application/json");
    assert.ok(Number(c.body.generationConfig.maxOutputTokens) >= 16_000);
  });

  it("bỏ qua phần 'thought' của model suy luận", async () => {
    const out = await make(fake(200, { candidates: [{ content: { parts: [{ text: "nghĩ...", thought: true }, { text: '{"a":1}' }] } }] })).run(input);
    assert.equal(out.text, '{"a":1}');
  });

  it("thiếu khoá → not_configured, không gọi mạng", async () => {
    const calls: Call[] = [];
    await assert.rejects(() => make(fake(200, {}, calls), "").run(input), (e: Error) => /Gemini API key/.test(e.message));
    assert.equal(calls.length, 0);
  });

  it("lỗi HTTP: nêu mã + lý do + gợi ý (key sai, quota)", async () => {
    await assert.rejects(() => make(fake(400, { error: { message: "API key not valid. Please pass a valid API key." } })).run(input), (e: Error) => /400/.test(e.message) && /không hợp lệ/.test(e.message));
    await assert.rejects(() => make(fake(429, { error: { message: "Quota exceeded" } })).run(input), (e: Error) => /429/.test(e.message) && /quota/i.test(e.message));
  });

  it("bị chặn hoặc rỗng → báo lỗi rõ lý do", async () => {
    await assert.rejects(() => make(fake(200, { promptFeedback: { blockReason: "SAFETY" } })).run(input), (e: Error) => /SAFETY/.test(e.message));
    await assert.rejects(() => make(fake(200, { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [] } }] })).run(input), (e: Error) => /MAX_TOKENS/.test(e.message));
  });

  it("gửi schema của lượt review để ép đúng định dạng; chat không gửi", async () => {
    const calls: Call[] = [];
    const schema = { type: "object", properties: { a: { type: "string" } } };
    await make(seq([[200, ok("{}")]], calls)).run({ ...input, schema });
    assert.deepEqual(calls[0]!.body.generationConfig.responseJsonSchema, schema);
    await make(seq([[200, ok("hi")]], calls)).ask!({ system: "S", user: "U", workdir: "." });
    assert.equal(calls[1]!.body.generationConfig.responseJsonSchema, undefined);
  });

  it("API từ chối schema (400) → gửi lại không schema và nhớ cho các lượt sau", async () => {
    const calls: Call[] = [];
    const p = make(seq([[400, { error: { message: "Invalid JSON payload received. Unknown name \"responseJsonSchema\"" } }], [200, ok("{}")]], calls));
    const out = await p.run({ ...input, schema: { type: "object" } });
    assert.equal(out.text, "{}");
    assert.equal(calls.length, 2);
    assert.ok(calls[0]!.body.generationConfig.responseJsonSchema && !calls[1]!.body.generationConfig.responseJsonSchema);
    await p.run({ ...input, schema: { type: "object" } });
    assert.equal(calls[2]!.body.generationConfig.responseJsonSchema, undefined, "model đã bị từ chối schema thì không gửi lại");
  });

  it("giới hạn đầu ra bị từ chối → hạ xuống mức an toàn", async () => {
    const calls: Call[] = [];
    await make(seq([[400, { error: { message: "maxOutputTokens must be less than 8192" } }], [200, ok("{}")]], calls)).run(input);
    assert.equal(calls[0]!.body.generationConfig.maxOutputTokens, 65_536);
    assert.equal(calls[1]!.body.generationConfig.maxOutputTokens, 32_768);
  });

  it("thử lại lỗi thoáng qua (503, 429 tạm thời) nhưng không thử lại khi hết hạn mức tháng", async () => {
    const calls: Call[] = [];
    const out = await make(seq([[503, { error: { message: "overloaded" } }], [429, { error: { message: "Resource has been exhausted (e.g. check quota)." } }], [200, ok("xong")]], calls)).ask!({ system: "S", user: "U", workdir: "." });
    assert.equal(out.text, "xong");
    assert.equal(calls.length, 3);
    const c2: Call[] = [];
    await assert.rejects(() => make(seq([[429, { error: { message: "Your project has exceeded its monthly spending cap." } }], [200, ok("x")]], c2)).run(input), (e: Error) => /429/.test(e.message) && /hạn mức|thanh toán/.test(e.message));
    assert.equal(c2.length, 1, "hết hạn mức tháng thì đợi cũng vô ích");
  });

  it("hết số lần thử vẫn lỗi 5xx → báo lỗi, không lặp vô hạn", async () => {
    const calls: Call[] = [];
    await assert.rejects(() => make(seq([[503, { error: { message: "overloaded" } }]], calls)).run(input), (e: Error) => /503/.test(e.message));
    assert.equal(calls.length, 3);
  });

  it("phản hồi rỗng do MALFORMED… thì gọi lại một lần; MAX_TOKENS làm JSON cụt thì báo rõ", async () => {
    const calls: Call[] = [];
    const out = await make(seq([[200, { candidates: [{ finishReason: "MALFORMED_RESPONSE", content: { parts: [] } }] }], [200, ok("{}")]], calls)).run(input);
    assert.equal(out.text, "{}");
    assert.equal(calls.length, 2);
    await assert.rejects(() => make(seq([[200, ok('{"summary":"cụt', { finishReason: "MAX_TOKENS" })]])).run(input), (e: Error) => /MAX_TOKENS/.test(e.message) && /giới hạn đầu ra/.test(e.message));
    // chat: câu trả lời bị cắt vẫn dùng được
    const chat = await make(seq([[200, ok("trả lời dở", { finishReason: "MAX_TOKENS" })]])).ask!({ system: "S", user: "U", workdir: "." });
    assert.equal(chat.text, "trả lời dở");
  });

  it("tính token: suy luận vào đầu ra, phần cache tách khỏi đầu vào (cả review lẫn chat)", async () => {
    const payload = { ...ok("{}"), usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 300, cachedContentTokenCount: 400 } };
    const expected = { inputTokens: 600, outputTokens: 500, cacheReadTokens: 400, cacheWriteTokens: 0 };
    assert.deepEqual((await make(fake(200, payload)).run(input)).tokens, expected);
    assert.deepEqual((await make(fake(200, payload)).ask!({ system: "S", user: "U", workdir: "." })).tokens, expected);
  });

  it("người dùng bấm Dừng → huỷ lượt gọi đang chờ, không thử lại", async () => {
    const ctl = new AbortController();
    let calls = 0;
    const hang = (async (_u: string, init: RequestInit) => { calls++; return new Promise((_, rej) => init.signal!.addEventListener("abort", () => rej(init.signal!.reason))); }) as unknown as typeof fetch;
    const p = make(hang).run({ ...input, signal: ctl.signal });
    setTimeout(() => ctl.abort(new DOMException("stop", "AbortError")), 20);
    await assert.rejects(p, (e: Error) => e.name === "AbortError");
    assert.equal(calls, 1);
  });
});
