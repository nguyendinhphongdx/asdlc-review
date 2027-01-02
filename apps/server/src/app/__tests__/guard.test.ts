import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import Fastify, { type FastifyInstance } from "fastify";
import { installErrorHandler } from "../../kernel/http.js";
import { dropSecrets } from "../../kernel/config.js";
import { silentLogger } from "../../kernel/logger.js";
import { createSession, installGuard } from "../http/guard.js";
import { AUTH, TEST_GUARD } from "./test-guard.js";

describe("khoá API", () => {
  let app: FastifyInstance;
  before(async () => {
    app = Fastify();
    installErrorHandler(app, silentLogger);
    installGuard(app, TEST_GUARD);
    app.get("/api/settings", () => ({ ok: true }));
    app.post("/api/merge", () => ({ ok: true }));
    app.get("/api/health", () => ({ ok: true }));
    app.post("/webhooks/:platform", () => ({ ok: true }));
    app.get("/app.js", () => "js");
    app.setNotFoundHandler((_req, reply) => reply.status(404).send("index"));
    await app.ready();
  });
  after(() => app.close());

  const call = async (method: "GET" | "POST" | "DELETE", url: string, headers: Record<string, string> = {}, payload?: object) => app.inject({ method, url, headers: { host: "localhost:4319", ...headers }, ...(payload ? { payload } : {}) });
  const status = async (...a: Parameters<typeof call>) => (await call(...a)).statusCode;
  const login = async () => String((await call("POST", "/api/session", { origin: "http://localhost:4319" }, { token: TEST_GUARD.token })).headers["set-cookie"]);

  it("không có token thì chỉ vào được trang tĩnh, health và webhook", async () => {
    const r = await call("GET", "/api/settings");
    assert.deepEqual([r.statusCode, r.json().error], [401, "session_required"]);
    assert.equal(await status("POST", "/api/merge"), 401);
    assert.deepEqual([await status("GET", "/app.js"), await status("GET", "/api/health"), await status("POST", "/webhooks/gitlab", { host: "abc.ngrok.app" })], [200, 200, 200]);
    assert.equal(await status("GET", "/api/settings", AUTH), 200);
    assert.equal(await status("GET", "/api/settings", { authorization: "Bearer sai" }), 401);
  });

  it("mã hoá đường dẫn không lách được", async () => {
    for (const url of ["/%61pi/settings", "/api/%73ettings", "/api/settings?x=/api/health", "/api/settings/", "//api/settings"]) assert.notEqual(await status("GET", url), 200, url);
  });

  it("DNS rebinding: tên máy lạ bị chặn kể cả khi có cookie hay token", async () => {
    const cookie = (await login()).split(";")[0]!;
    for (const host of ["evil.example", "evil.example:4319", "localhost.evil.example", "a b"]) {
      assert.equal(await status("GET", "/api/settings", { host, cookie, ...AUTH }), 403, host);
      assert.equal(await status("GET", "/api/health", { host }), 403, host);
    }
    for (const host of ["127.0.0.1:4319", "[::1]:4319", "review.example.com", "LOCALHOST:5173"]) assert.equal(await status("GET", "/api/settings", { host, ...AUTH }), 200, host);
  });

  it("CSRF: thay đổi dữ liệu chỉ nhận từ chính trang của app, kể cả với app khác trên localhost", async () => {
    const cookie = (await login()).split(";")[0]!;
    const post = (h: Record<string, string>) => status("POST", "/api/merge", { cookie, ...h });
    const foreign: Record<string, string>[] = [{ origin: "https://evil.example" }, { origin: "http://localhost:3000" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }];
    for (const h of foreign) assert.equal(await post(h), 403, JSON.stringify(h));
    assert.equal(await post({ origin: "http://localhost:4319" }), 200);
    assert.equal(await post({ origin: "https://review.example.com" }), 200, "sau reverse proxy đổi Host");
    assert.equal(await post({}), 200, "client không phải trình duyệt");
  });

  it("đăng nhập: cookie chỉ server đọc được, sai mã thì từ chối, không có CORS", async () => {
    const set = await login();
    assert.match(set, /^mrd_session_4319=\d+\.[\w-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
    assert.ok(!set.includes(TEST_GUARD.token));
    const r = await call("GET", "/api/settings", { cookie: `other=1; ${set.split(";")[0]}`, origin: "http://localhost:3000" });
    assert.deepEqual([r.statusCode, r.headers["access-control-allow-origin"]], [200, undefined]);
    const bad = await call("POST", "/api/session", {}, { token: "sai" });
    assert.deepEqual([bad.statusCode, bad.json().error, bad.headers["set-cookie"]], [401, "unauthorized", undefined]);
    assert.equal(await status("POST", "/api/session", { origin: "https://evil.example" }, { token: TEST_GUARD.token }), 403);
    assert.deepEqual([(await call("GET", "/api/session")).json(), (await call("GET", "/api/session", { cookie: set.split(";")[0]! })).json()], [{ authenticated: false }, { authenticated: true }]);
  });

  it("phiên: hết hạn, bị sửa hoặc ký bằng token cũ đều không dùng được", () => {
    const s = createSession("a"), now = Date.now(), v = s.issue(now);
    assert.ok(s.verify(v, now));
    assert.equal(s.verify(v, now + 31 * 86_400_000), null);
    assert.equal(s.verify(v.replace(/^\d+/, (e) => String(Number(e) + 1)), now), null);
    assert.equal(createSession("b").verify(v, now), null);
    for (const x of [undefined, "", ".", "1.", "x.y"]) assert.equal(s.verify(x, now), null);
  });

  it("secret của app không lọt sang tiến trình con, khoá của CLI AI thì giữ lại", () => {
    const env: NodeJS.ProcessEnv = { MRD_SECRET_KEY: "x", MRD_API_TOKEN: "x", GITLAB_TOKEN: "x", OPENAI_API_KEY: "k", PATH: "/bin" };
    dropSecrets(env);
    assert.deepEqual(env, { OPENAI_API_KEY: "k", PATH: "/bin" });
  });
});
