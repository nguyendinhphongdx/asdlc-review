const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
/** Mã thoát Windows cho tiến trình bị ngắt (STATUS_CONTROL_C_EXIT). */
const CTRL_C_EXIT = 0xc000013a;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Rút thông báo có ích từ đầu ra của một lần `codex exec` thất bại. Đầu ra thường toàn nhiễu (log khởi động,
 * hook, cài skill) còn lỗi thật nằm lẫn bên trong, nên ưu tiên: lỗi API dạng JSON → các dòng ERROR → vài dòng cuối.
 */
export function explainCodexFailure(code: number, stderr: string, stdout: string): string {
  const text = `${stderr}\n${stdout}`.replace(ANSI, "");
  const exit = (code >>> 0) === CTRL_C_EXIT ? `exit ${code} = 0xC000013A: tiến trình codex bị ngắt đột ngột` : `exit ${code}`;

  const api: string[] = [];
  for (const m of text.matchAll(/\{"type":"error"[^\n]*\}/g)) {
    try {
      const o = JSON.parse(m[0]) as { status?: number; error?: { type?: string; message?: string }; message?: string };
      const msg = o.error?.message ?? o.message;
      if (msg) api.push(`API ${o.status ?? ""} ${o.error?.type ?? ""}: ${msg}`.replace(/\s+/g, " ").replace("API  ", "API "));
    } catch { /* không phải JSON trọn vẹn: bỏ qua */ }
  }
  if (api.length) return `${exit}. ${clip([...new Set(api)].at(-1)!, 500)}`;

  const lines = text.split("\n").map((l) => l.replace(/^\s*\d{4}-\d\d-\d\dT[\d:.]+Z\s*/, "").trim()).filter(Boolean);
  // Dòng lỗi thật (Error:/ERROR) trước; "failed/denied" chỉ làm dự phòng, vì cảnh báo cũng hay chứa chữ error.
  const strong = lines.filter((l) => /^(Error|Fatal|Panic)\b|\bERROR\b/.test(l));
  const errors = strong.length ? strong : lines.filter((l) => /\b(failed|denied|not found)\b/i.test(l));
  const picked = (errors.length ? errors : lines).slice(-3).map((l) => clip(l, 220));
  return picked.length ? `${exit}. ${picked.join(" | ")}` : `${exit}. (không có đầu ra)`;
}

/**
 * Mã model của Codex luôn viết thường, không dấu cách (`gpt-6.2-sol`), còn menu /model hiện tên đẹp (`GPT-6.2-Sol`, `GPT-6.1 Terra`):
 * người dùng hay gõ nhầm tên hiển thị, nên quy về mã.
 */
export function normalizeCodexModel(model: string): string {
  return model.trim().toLowerCase().replace(/\s+/g, "-");
}

/** Codex từ chối model (vd. tài khoản ChatGPT không dùng được `gpt-5.4`): cần chọn model khác. */
export function isModelRejected(text: string): boolean {
  return /model_not_found|model_not_in_accessible_catalog|model is not supported/i.test(text);
}
