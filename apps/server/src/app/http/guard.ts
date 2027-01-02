import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { ModuleError } from "../../kernel/errors.js";

export interface GuardOptions {
  /** Token truy cập API (chuỗi ngẫu nhiên dài). Ai có token thì có toàn quyền. */
  token: string;
  /** Địa chỉ công khai của app: tên máy trong này được chấp nhận ngoài localhost. */
  publicUrl: string;
  port: number;
}

const SESSION_DAYS = 30;
const DAY_S = 86_400;
/** Đường dẫn `/api` không cần đăng nhập: trạng thái sống của server và chính việc đăng nhập. */
const OPEN = new Set(["/api/health", "/api/session"]);
const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
const parseHost = (host: string | undefined): URL | null => {
  try { return host ? new URL(`http://${host}`) : null; } catch { return null; }
};

/** Cookie phiên `<hết hạn>.<chữ ký>`: không cần lưu gì, đổi token là mọi phiên cũ hết hiệu lực. */
export function createSession(token: string) {
  const sign = (exp: number) => createHmac("sha256", token).update(`session:${exp}`).digest("base64url");
  return {
    issue: (now = Date.now()) => { const exp = Math.floor(now / 1000) + SESSION_DAYS * DAY_S; return `${exp}.${sign(exp)}`; },
    /** Thời điểm hết hạn (giây), null nếu không hợp lệ. */
    verify(value: string | undefined, now = Date.now()): number | null {
      const [exp, sig] = (value ?? "").split(".", 2);
      if (!exp || !sig || !/^\d{1,12}$/.test(exp) || !same(sig, sign(Number(exp)))) return null;
      return Number(exp) * 1000 > now ? Number(exp) : null;
    },
  };
}

/**
 * Khoá API: app chạy ở localhost nhưng trình duyệt cho mọi trang web gửi request tới đó.
 * - `Host` lạ bị từ chối (chặn DNS rebinding), trừ webhook vì GitLab có thể gọi qua tunnel và đã có secret riêng.
 * - Request có thay đổi dữ liệu phải đến từ chính trang của app (chặn CSRF, kể cả từ app khác trên localhost).
 * - Mọi `/api/*` cần token hoặc cookie phiên. Quyết định theo route đã khớp, không theo URL thô, nên không lách được bằng cách mã hoá đường dẫn.
 */
export function installGuard(app: FastifyInstance, o: GuardOptions): void {
  const pub = new URL(o.publicUrl);
  const hosts = new Set([...LOCAL, pub.hostname]);
  const session = createSession(o.token);
  const cookieName = `mrd_session_${o.port}`; // cookie không phân biệt cổng: hai bản app trên một máy không đè nhau

  const cookieOf = (req: FastifyRequest) =>
    (req.headers.cookie ?? "").split(";").map((c) => c.trim()).find((c) => c.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  const expiry = (req: FastifyRequest) => session.verify(cookieOf(req));
  const hasToken = (req: FastifyRequest) => {
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    return bearer !== undefined && same(bearer, o.token);
  };
  const setCookie = (req: FastifyRequest, reply: FastifyReply, value: string, maxAge: number) =>
    reply.header("set-cookie", `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${req.headers["x-forwarded-proto"] === "https" ? "; Secure" : ""}`);
  const sameOrigin = (req: FastifyRequest) => {
    const { origin, host } = req.headers;
    if (origin === undefined) return req.headers["sec-fetch-site"] === undefined || ["same-origin", "none"].includes(String(req.headers["sec-fetch-site"]));
    return URL.canParse(origin) && [host, pub.host].includes(new URL(origin).host);
  };

  app.addHook("onRequest", async (req) => {
    const route = req.routeOptions.url ?? "";
    if (route.startsWith("/webhooks/")) return;
    const host = parseHost(req.headers.host);
    if (!host || !hosts.has(host.hostname)) throw new ModuleError("http", "forbidden", "Địa chỉ truy cập không được phép. Nếu mở app qua tên máy khác, hãy đặt PUBLIC_URL");
    if (!route.startsWith("/api/")) return; // trang tĩnh; `/mcp/*` tự kiểm token dùng một lần
    if (!["GET", "HEAD"].includes(req.method) && !sameOrigin(req)) throw new ModuleError("http", "forbidden", "Yêu cầu đến từ trang khác");
    if (OPEN.has(route) || hasToken(req) || expiry(req) !== null) return;
    throw new ModuleError("http", "session_required", "Cần đăng nhập");
  });

  app.get("/api/session", async (req, reply) => {
    const exp = expiry(req);
    // Gia hạn khi đã dùng quá nửa thời gian, để người dùng thường xuyên không phải đăng nhập lại.
    if (exp !== null && exp - Date.now() / 1000 < (SESSION_DAYS * DAY_S) / 2) setCookie(req, reply, session.issue(), SESSION_DAYS * DAY_S);
    return { authenticated: exp !== null || hasToken(req) };
  });
  app.post("/api/session", async (req, reply) => {
    if (!same(z.object({ token: z.string().max(500) }).parse(req.body).token, o.token)) throw new ModuleError("http", "unauthorized", "Mã truy cập không đúng");
    return setCookie(req, reply, session.issue(), SESSION_DAYS * DAY_S).status(204).send();
  });
  app.delete("/api/session", async (req, reply) => setCookie(req, reply, "", 0).status(204).send());
}
