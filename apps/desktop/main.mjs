// Vỏ Electron mỏng: chạy server, mở cửa sổ tới server. Không chứa logic nghiệp vụ.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkLatest, installUpdate } from "./updater.mjs";
import { app, BrowserWindow, ipcMain, Menu, Notification, Tray, nativeImage, safeStorage, shell } from "electron";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** App GUI không thừa hưởng PATH của shell: bổ sung các nơi thường cài claude/codex/git/node. */
function richPath() {
  const home = os.homedir();
  // CLI cài bằng npm thường nằm trong thư mục của trình quản lý phiên bản Node (nvm, volta, asdf…) hoặc npm global của Windows.
  const nvmDir = path.join(process.env.NVM_DIR ?? path.join(home, ".nvm"), "versions/node");
  const nvmBins = existsSync(nvmDir) ? readdirSync(nvmDir).sort().reverse().map((v) => path.join(nvmDir, v, "bin")) : [];
  const win = process.platform === "win32" ? [path.join(process.env.APPDATA ?? path.join(home, "AppData/Roaming"), "npm")] : [];
  const extra = [path.join(home, ".local/bin"), path.join(home, ".claude/local"), path.join(home, ".npm-global/bin"), ...nvmBins, path.join(home, ".volta/bin"), path.join(home, ".asdf/shims"), path.join(home, ".bun/bin"), path.join(home, "Library/pnpm"), ...win, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
  return [...new Set([...extra, ...(process.env.PATH ?? "").split(path.delimiter)])].filter(Boolean).join(path.delimiter);
}
const port = process.env.PORT ?? "4319";
const url = `http://127.0.0.1:${port}`;
/** Token truy cập API, mới mỗi lần mở app; chỉ truyền cho server con và cửa sổ của app. */
const apiToken = process.env.MRD_API_TOKEN ?? randomBytes(32).toString("hex");
const api = (p) => fetch(`${url}${p}`, { headers: { authorization: `Bearer ${apiToken}` } });
let server;
let win;
let tray;
let quitting = false;

/** Khoá mã hoá secret trong DB: sinh một lần, cất bằng keychain hệ điều hành (safeStorage), không nằm cạnh DB. */
function masterKey() {
  if (process.env.MRD_SECRET_KEY || !safeStorage.isEncryptionAvailable()) return process.env.MRD_SECRET_KEY ?? "";
  const file = path.join(app.getPath("userData"), "secret.key.enc");
  try {
    if (existsSync(file)) return safeStorage.decryptString(readFileSync(file));
    const key = randomBytes(32).toString("hex");
    writeFileSync(file, safeStorage.encryptString(key), { mode: 0o600 });
    return key;
  } catch (err) {
    console.error("không dùng được keychain, server sẽ tự tạo khoá file:", err.message);
    return "";
  }
}

// ---- Cập nhật: trang web gọi qua preload; kết quả kiểm tra nền được đẩy về để hiện chấm báo ở sidebar ----
let latestInfo = null;
let updating = false;
const emit = (d) => win?.webContents.send("upd:event", d);
const publicInfo = (i) => i && { current: i.current, latest: i.latest, available: i.available, canAuto: i.canAuto, page: i.page };
async function backgroundCheck() {
  try { latestInfo = await checkLatest(); if (latestInfo.available) emit({ type: "available", info: publicInfo(latestInfo) }); } catch (err) { console.error("kiểm tra cập nhật lỗi:", err.message); }
}
ipcMain.handle("upd:version", () => ({ version: app.getVersion(), packaged: app.isPackaged }));
ipcMain.handle("upd:state", () => publicInfo(latestInfo));
ipcMain.handle("upd:check", async () => { latestInfo = await checkLatest(); return publicInfo(latestInfo); });
ipcMain.handle("upd:install", async () => {
  if (updating || !latestInfo?.available) return;
  updating = true;
  try { await installUpdate(latestInfo, (p) => emit({ type: "progress", ...p }), () => app.quit()); }
  catch (err) { updating = false; emit({ type: "error", message: String(err.message ?? err) }); }
});

function startServer() {
  server = spawn(process.execPath, ["--import", "tsx", "--env-file-if-exists=../../.env", "src/main.ts"], {
    cwd: path.join(root, "apps/server"),
    env: {
      ...process.env, ELECTRON_RUN_AS_NODE: "1", WEB_DIST: path.join(root, "apps/web/dist"), PORT: port, APP_VERSION: app.getVersion(), MRD_SECRET_KEY: masterKey(), MRD_API_TOKEN: apiToken, PATH: richPath(),
      // Bản đóng gói: dữ liệu để ở thư mục người dùng (không ghi vào bundle), hàng đợi lưu trong SQLite, quét MR định kỳ vì máy cá nhân khó nhận webhook.
      ...(app.isPackaged ? { DATA_DIR: path.join(app.getPath("userData"), "data"), REDIS_URL: process.env.REDIS_URL ?? "sqlite", POLL_INTERVAL_MIN: process.env.POLL_INTERVAL_MIN ?? "5" } : {}),
    },
    stdio: "inherit",
    windowsHide: true,
  });
  server.on("exit", (code) => { if (!quitting) console.error(`server thoát (${code})`); });
}

/** Tắt hẳn server con (Windows: cả cây tiến trình, vì SIGTERM không đảm bảo kết thúc và tiến trình còn sống sẽ giữ cổng + file của bản cũ). */
function killServer() {
  if (!server?.pid) return;
  try { if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); else server.kill("SIGTERM"); } catch { /* đã thoát */ }
}

/** Server của bản cũ còn sống (mồ côi sau khi cập nhật/đóng không sạch) sẽ giữ cổng và phục vụ giao diện cũ: tìm và tắt nó trước khi chạy server mới. */
async function clearStaleServer() {
  let h;
  try { h = await (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1500) })).json(); } catch { return; } // cổng trống
  if (!h || typeof h.version !== "string") return; // không phải server của app này, không đụng
  try {
    const pids = process.platform === "win32"
      ? [...new Set(execFileSync("netstat", ["-ano", "-p", "tcp"], { encoding: "utf8", windowsHide: true }).split(/\r?\n/).filter((l) => l.includes(`:${port} `) && /LISTENING/i.test(l)).map((l) => l.trim().split(/\s+/).pop()))]
      : execFileSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" }).split(/\s+/).filter(Boolean);
    for (const pid of pids) {
      if (!pid || Number(pid) === process.pid) continue;
      if (process.platform === "win32") execFileSync("taskkill", ["/PID", pid, "/T", "/F"], { stdio: "ignore", windowsHide: true }); else process.kill(Number(pid), "SIGTERM");
    }
    await new Promise((r) => setTimeout(r, 1200));
  } catch (err) { console.error("không tắt được server cũ:", err.message); }
}

async function waitReady(tries = 60) {
  for (let i = 0; i < tries; i++) {
    try { if ((await fetch(`${url}/api/health`)).ok) return true; } catch { /* chưa lên */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/**
 * Thông báo hệ điều hành khi review xong/lỗi lúc cửa sổ không đang được xem (đã ẩn, thu nhỏ hoặc không focus).
 * Main process tự nghe SSE của server nên vẫn chạy khi cửa sổ đóng xuống khay.
 */
function notify(title, body, route) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: false });
  n.on("click", () => { win?.show(); win?.focus(); if (route) void win?.loadURL(`${url}${route}`); });
  n.show();
}
const watching = () => !!win && win.isVisible() && !win.isMinimized() && win.isFocused();
/**
 * Comment app tự đăng (hoặc đăng lỗi). Đăng dồn dập (quét cả repo) thì gộp thành một thông báo, không bắn hàng trăm cái.
 * Comment do người dùng tự bấm đăng thì họ đã biết nên không báo.
 */
const commented = new Set(); // run đã báo "đăng comment" thì khỏi báo thêm "Review xong"
let pending = [];
let flushTimer;
function onComment(ev) {
  if (ev.source !== "auto" && ev.source !== "merge") return;
  if (ev.runId) commented.add(ev.runId);
  pending.push(ev);
  flushTimer ??= setTimeout(() => void flushComments(), 8000);
}
async function flushComments() {
  const batch = pending; pending = []; flushTimer = undefined;
  if (watching()) return; // đang mở app thì đã có thông báo trong app
  let posts = [];
  try { posts = await (await api(`/api/comments?limit=300`)).json(); } catch { /* vẫn báo số lượng */ }
  const ids = new Set(batch.map((e) => e.id));
  const mine = posts.filter((p) => ids.has(p.id));
  const failed = batch.filter((e) => e.failed).length;
  if (batch.length > 3 || mine.length < batch.length) {
    const who = [...new Set(mine.map((p) => p.author))].slice(0, 4).join(", ");
    return notify(`App vừa tự xử lý ${batch.length - failed} MR (comment, merge)${failed ? `, ${failed} MR lỗi` : ""}`, who ? `Tác giả: ${who}…` : "Mở app để xem danh sách", "/?comments=1");
  }
  for (const p of mine) {
    notify(p.source === "merge" ? (p.error ? `Tự merge lỗi: !${p.iid}` : `Đã tự merge !${p.iid}`) : p.error ? `Đăng comment lỗi: !${p.iid}` : `Đã đăng comment lên !${p.iid}`, `${p.title}\n${p.repo} · @${p.author}${p.score != null ? ` · ${p.score} điểm` : ""}${p.issues ? ` · ${p.issues} vấn đề` : ""}`, p.runId ? `/reviews/${p.runId}` : "/?comments=1");
  }
}
/** Lượt review chạy ngầm vừa vào hàng đợi. Gộp như comment để quét cả repo không bắn hàng loạt. */
let starting = [];
let startTimer;
function onRunStatus(ev) {
  if (ev.status !== "queued" || !ev.trigger || ev.trigger === "manual") return;
  starting.push(ev.runId);
  startTimer ??= setTimeout(() => void flushStarted(), 5000);
}
async function flushStarted() {
  const batch = starting; starting = []; startTimer = undefined;
  if (watching()) return;
  if (batch.length > 3) return notify(`AI bắt đầu review ${batch.length} MR`, "Mở app để theo dõi", "/");
  for (const runId of batch) {
    let r = null;
    try { r = await (await api(`/api/reviews/${encodeURIComponent(runId)}`)).json(); } catch { /* vẫn báo, chỉ thiếu chi tiết */ }
    notify("AI bắt đầu review", r?.mr ? `!${r.mr.iid} ${r.mr.title}\n@${r.mr.authorUsername}` : "Một merge request", `/reviews/${runId}`);
  }
}
async function onRunDone(kind, runId) {
  if (kind === "completed" && commented.delete(runId)) return;
  if (watching()) return;
  let r = null;
  try { r = await (await api(`/api/reviews/${encodeURIComponent(runId)}`)).json(); } catch { /* vẫn báo, chỉ thiếu chi tiết */ }
  const mr = r?.mr ? `!${r.mr.iid} ${r.mr.title}` : "Một merge request";
  if (kind === "completed") notify("Review xong", `${mr}${r?.score != null ? ` — ${r.score} điểm${r.grade ? ` (${r.grade})` : ""}` : ""}`, `/reviews/${runId}`);
  else notify("Review thất bại", mr, `/reviews/${runId}`);
}
async function listenEvents() {
  for (;;) {
    try {
      const res = await api(`/api/events`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const dec = new TextDecoder();
      let buf = "";
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (ev === "status" && data) { try { onRunStatus(JSON.parse(data)); } catch { /* bỏ qua gói hỏng */ } }
          if (ev === "comment" && data) { try { onComment(JSON.parse(data)); } catch { /* bỏ qua gói hỏng */ } }
          if ((ev === "completed" || ev === "failed") && data) { try { void onRunDone(ev, JSON.parse(data).runId); } catch { /* bỏ qua gói hỏng */ } }
        }
      }
    } catch { /* server chưa lên/đã rớt: thử nối lại */ }
    if (quitting) return;
    await new Promise((r) => setTimeout(r, 3000));
  }
}

async function createWindow() {
  win = new BrowserWindow({ width: 1280, height: 820, title: "ASDLC Review", webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(path.dirname(fileURLToPath(import.meta.url)), "preload.cjs") } });
  win.webContents.setWindowOpenHandler(({ url: u }) => { void shell.openExternal(u); return { action: "deny" }; });
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  await win.loadURL((await waitReady()) ? `${url}/#token=${apiToken}` : `data:text/plain,Server không khởi động được`);
}

app.setName("ASDLC Review");
// Windows chỉ hiện thông báo khi app có AppUserModelID trùng với shortcut do bộ cài tạo (installer.iss).
if (process.platform === "win32") app.setAppUserModelId("vn.asdlc.review");
// Chỉ một bản chạy cùng lúc: mở lần hai thì đưa cửa sổ đang có lên trước (tránh hai app tranh một cổng/DB).
if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => { win?.show(); win?.focus(); });
app.whenReady().then(async () => {
  if (!app.hasSingleInstanceLock()) return;
  // Chạy dev (`electron .`) thì Dock mặc định là icon Electron; bản đóng gói đã có icon riêng.
  if (process.platform === "darwin") app.dock?.setIcon(nativeImage.createFromPath(path.join(path.dirname(fileURLToPath(import.meta.url)), "icon-mac.png")));
  await clearStaleServer();
  startServer();
  await createWindow();
  tray = new Tray(nativeImage.createEmpty());
  tray.setTitle("MR");
  tray.setContextMenu(Menu.buildFromTemplate([{ label: "Mở", click: () => win.show() }, { label: `Phiên bản v${app.getVersion()}…`, click: () => { win.show(); void win.loadURL(`${url}/settings?tab=version`); } }, { label: "Thoát", click: () => app.quit() }]));
  tray.on("click", () => win.show());
  void listenEvents();
  setTimeout(() => void backgroundCheck(), 15_000);
  setInterval(() => void backgroundCheck(), 6 * 3600_000);
});
app.on("activate", () => win?.show());
app.on("before-quit", () => { quitting = true; killServer(); });
