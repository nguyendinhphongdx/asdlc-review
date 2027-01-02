export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const signedOut = new Set<() => void>();
/** Báo khi phiên đăng nhập hết hạn. Trả hàm huỷ đăng ký. */
export function onSignedOut(cb: () => void): () => void {
  signedOut.add(cb);
  return () => void signedOut.delete(cb);
}

/** Điểm gọi mạng duy nhất của web; các feature chỉ gọi qua đây (R18). */
export async function request<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;
  if (init?.json !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(init.json);
  }
  const res = await globalThis.fetch(path, { ...init, headers: { ...headers, ...(init?.headers as Record<string, string>) }, body: payload });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let body: { message?: string; error?: string } = {};
    try { body = JSON.parse(text) as typeof body; } catch { /* giữ text */ }
    // 401 còn có thể là lỗi token GitLab, nên dựa vào mã lỗi chứ không dựa vào status.
    if (body.error === "session_required") signedOut.forEach((cb) => cb());
    const msg = body.message ?? body.error ?? text;
    throw new ApiError(res.status, msg || res.statusText);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};
