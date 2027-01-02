import { ApiError, onSignedOut, request } from "./http.js";

export const getSession = () => request<{ authenticated: boolean }>("/api/session");
export const login = (token: string) => request<void>("/api/session", { method: "POST", json: { token } });
export { onSignedOut };

/** Mã truy cập trong link đăng nhập (`/#token=…`). Nằm sau dấu # nên không tới server hay log; đọc xong thì xoá khỏi thanh địa chỉ. */
export function takeTokenFromUrl(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
  if (token) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return token;
}

/** Đăng nhập bằng mã trong link nếu có; link cũ thì vẫn dùng phiên đang còn hạn. */
export async function openSession(): Promise<boolean> {
  const token = takeTokenFromUrl();
  if (token) {
    try { await login(token); return true; } catch (err) { if (!(err instanceof ApiError) || err.status !== 401) throw err; }
  }
  return (await getSession()).authenticated;
}
