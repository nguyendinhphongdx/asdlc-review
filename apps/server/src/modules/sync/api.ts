import type { SyncConflictDto, SyncResultDto, SyncState, SyncStatusDto } from "@mrd/contracts";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Db } from "../../kernel/db.js";
import { ModuleError } from "../../kernel/errors.js";
import type { SyncTableSpec } from "../../kernel/sync-table.js";
import { seal, unseal } from "./domain/crypto.js";
import { mergeSnapshots, summarize, type Choice, type Snapshot } from "./domain/merge.js";
import { createBackups, type BackupReason } from "./infra/backups.js";
import { createRemote, DEFAULT_BRANCH, Rejected, type Head, type Version } from "./infra/remote.js";
import { createStore } from "./infra/store.js";
import { createFileOps } from "./application/files.js";
import { createVersionOps } from "./application/versions.js";
import type { SyncPorts } from "./ports.js";

const KEEP = 10; // số phiên bản còn giữ dữ liệu trên repo
/** Chu kỳ tự đẩy mặc định (phút): lượt tự đẩy cách bản mới nhất tối thiểu chừng này, để lịch sử không đầy những bản vụn. */
const PUSH_EVERY_MIN = 10;
export interface SyncDeps { db: Db; tables: SyncTableSpec[]; dir: () => string; appVersion: string; hostName: string; ports: SyncPorts }
export interface Local { url: string | null; branch?: string; machineId: string; machineName: string; autoSync: boolean; pushEveryMin?: number; base: string | null; runner: boolean }
export interface Bundle { app: string; tables: Snapshot; base?: { id: string; tables: Snapshot } | null }

export const fail = (message: string, code: "invalid_input" | "conflict" | "upstream_error" = "conflict") => new ModuleError("sync", code, message);
export const newer = (a: string, b: string) => Boolean(a && b) && a.localeCompare(b, undefined, { numeric: true }) > 0;
const hasData = (s: Snapshot) => ["repository", "member", "mergeRequest", "agentLesson", "customFramework"].some((t) => s[t]?.length);

export function createSyncModule(deps: SyncDeps) {
  const store = createStore(deps.db, deps.tables);
  // Có token riêng thì dùng cho đúng địa chỉ repo đồng bộ; không thì theo token nền tảng hoặc đăng nhập git của máy.
  let pendingToken: string | undefined;
  const remote = createRemote(path.join(deps.dir(), "sync"), (url) => {
    const token = pendingToken ?? deps.ports.token.get();
    if (!token || !url.startsWith("https://")) return deps.ports.auth(url);
    const b64 = Buffer.from(`x-access-token:${token}`).toString("base64");
    return { header: `Authorization: Basic ${b64}`, secrets: [token, b64] };
  });
  const file = (name: string) => path.join(deps.dir(), "sync", name);
  const backups = createBackups(file("backups"));
  let chain: Promise<unknown> = Promise.resolve();
  /** Mọi thao tác ghi (đẩy, lấy, trộn) chạy lần lượt. */
  const locked = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.catch(() => undefined).then(fn);
    chain = next;
    return next;
  };
  let cache: { at: number; head: Head } | null = null;
  let baseCache: { id: string; tables: Snapshot } | null = null;

  async function local(): Promise<Local> {
    try { return JSON.parse(await readFile(file("state.json"), "utf8")) as Local; } catch { /* lần đầu */ }
    const fresh: Local = { url: null, machineId: randomUUID(), machineName: deps.hostName, autoSync: true, base: null, runner: true };
    await save(fresh);
    return fresh;
  }
  async function save(s: Local) {
    await mkdir(path.dirname(file("state.json")), { recursive: true });
    await writeFile(file("state.json"), JSON.stringify(s), { mode: 0o600 });
  }
  const password = () => {
    const p = deps.ports.password.get();
    if (!p) throw fail("Chưa đặt mật khẩu đồng bộ", "invalid_input");
    return p;
  };
  const head = async (s: Local, fresh = true): Promise<Head> => {
    if (!fresh && cache && Date.now() - cache.at < 30_000) return cache.head;
    const h = await remote.head(s.url!, s.branch ?? DEFAULT_BRANCH).catch((e: unknown) => { throw fail(`Không đọc được repo đồng bộ: ${String((e as Error).message ?? e).slice(0, 300)}`, "upstream_error"); });
    cache = { at: Date.now(), head: h };
    return h;
  };
  const readBase = async (s: Local): Promise<Snapshot | null> => {
    if (!s.base) return null;
    if (baseCache?.id === s.base) return baseCache.tables;
    try {
      baseCache = { id: s.base, tables: unseal<Bundle>(await readFile(file("base.bin"), "utf8"), password()).tables };
      return baseCache.tables;
    } catch { return null; }
  };
  async function setBase(s: Local, id: string, tables: Snapshot) {
    await writeFile(file("base.bin"), seal({ app: deps.appVersion, tables } satisfies Bundle, password()), { mode: 0o600 });
    await save({ ...s, base: id });
  }
  /** So máy này với gốc chung và với bản mới nhất trên repo. */
  async function compare(s: Local, fresh = true) {
    const h = await head(s, fresh);
    const mine = await store.dump();
    const base = await readBase(s);
    const changes = base ? store.changes(base, mine) : hasData(mine) ? store.changes({}, mine) : [];
    const latest = h.manifest.versions.at(-1);
    const remoteNew = Boolean(latest && latest.id !== s.base);
    // MR chỉ là bản chiếu của GitLab/GitHub, máy nào poll cũng tự cập nhật: riêng việc đó chưa tính là thay đổi cần đẩy.
    const own = changes.filter((x) => x.table !== "mergeRequest" || x.added || x.removed);
    const state: SyncState = remoteNew && own.length ? "diverged" : remoteNew ? "behind" : own.length || !latest ? "ahead" : "synced";
    return { h, mine, base, changes, latest, state };
  }
  async function load(s: Local, v: Version): Promise<Snapshot> {
    if (!v.chunks) throw fail("Bản này đã được dọn, chỉ còn trong lịch sử");
    if (newer(v.app, deps.appVersion)) throw fail(`Bản này tạo bởi app ${v.app}, mới hơn máy này. Hãy cập nhật app rồi lấy lại`);
    const sealed = await remote.data(s.url!, v);
    try { return unseal<Bundle>(sealed, password()).tables; } catch { throw fail("Không giải mã được dữ liệu: sai mật khẩu đồng bộ?", "invalid_input"); }
  }
  /** Thay dữ liệu máy này; bản đang có (kèm gốc chung lúc đó) được sao lưu trước. */
  async function replace(tables: Snapshot, mine: Snapshot, key: string, reason: BackupReason) {
    if (await deps.ports.busy()) throw fail("Đang có review chạy hoặc chờ. Đợi xong rồi thử lại");
    const s = await local();
    const base = await readBase(s);
    await backups.add(reason, seal({ app: deps.appVersion, tables: mine, base: base && s.base ? { id: s.base, tables: base } : null } satisfies Bundle, deps.ports.password.get() ?? key));
    await store.apply(tables);
    deps.ports.applied();
  }
  const version = (s: Local, parents: string[], summary: string[]): Version => ({ id: randomUUID().slice(0, 12), parents, machine: { id: s.machineId, name: s.machineName }, at: new Date().toISOString(), app: deps.appVersion, summary: summary.slice(0, 12), chunks: 0 });
  async function publish(s: Local, h: Head, added: { v: Version; tables: Snapshot }[], runner = h.manifest.runner) {
    const data = added.map(({ v, tables }) => {
      const sealed = seal({ app: deps.appVersion, tables } satisfies Bundle, password());
      v.chunks = remote.chunks(sealed);
      return { id: v.id, sealed };
    });
    const all = [...h.manifest.versions, ...added.map((a) => a.v)];
    const expired = all.filter((v) => v.chunks).slice(0, -KEEP);
    const drop = expired.filter((v) => !data.some((d) => d.id === v.id)).map((v) => v.id);
    const versions = all.map((v) => (expired.includes(v) ? { ...v, chunks: 0 } : v));
    try {
      await remote.push(s.url!, h, { format: 1, runner: runner ?? { id: s.machineId, name: s.machineName }, versions }, data, drop);
    } catch (e) {
      cache = null;
      if (e instanceof Rejected) throw fail("Máy khác vừa đẩy trước. Lấy bản mới rồi thử lại");
      throw fail(`Không đẩy được: ${String((e as Error).message ?? e).slice(0, 300)}`, "upstream_error");
    }
    cache = null;
  }

  async function push(): Promise<SyncResultDto> {
    const s = await local();
    if (!s.url) throw fail("Chưa kết nối đồng bộ", "invalid_input");
    const c = await compare(s);
    if (c.state === "behind" || c.state === "diverged") throw fail("Trên repo có bản mới hơn. Lấy hoặc trộn trước");
    if (c.state === "synced") return { ok: true, message: "Không có gì mới để đẩy" };
    const v = version(s, s.base ? [s.base] : [], summarize(c.changes));
    await publish(s, c.h, [{ v, tables: c.mine }]);
    await setBase(s, v.id, c.mine);
    return { ok: true, message: "Đã đẩy lên repo" };
  }

  /** Lấy bản mới nhất khi máy này không có gì đáng kể chưa đẩy. */
  async function take(s: Local, c: Awaited<ReturnType<typeof compare>>, reason: BackupReason = "pull") {
    const theirs = await load(s, c.latest!);
    // Giữ lại phần máy này tự cập nhật (trạng thái MR mới hơn).
    const target = c.base && c.changes.length ? mergeSnapshots(deps.tables, c.base, c.mine, theirs).merged : theirs;
    await replace(target, c.mine, password(), reason);
    await setBase(s, c.latest!.id, theirs);
  }

  const files = createFileOps({ appVersion: deps.appVersion, store, backups, locked, local, save, setBase, replace, password, hasPassword: () => Boolean(deps.ports.password.get()), forgetBase: () => { baseCache = null; } });

  const versions = createVersionOps({ tables: deps.tables, store, locked, load: async (id) => {
    const s = await local();
    if (!s.url) throw fail("Chưa kết nối đồng bộ", "invalid_input");
    const v = (await head(s)).manifest.versions.find((x) => x.id === id);
    if (!v) throw fail("Không tìm thấy phiên bản", "invalid_input");
    return { app: v.app, tables: await load(s, v) };
  } });

  return {
    async status(refresh = false): Promise<SyncStatusDto> {
      const s = await local();
      const machine = { id: s.machineId, name: s.machineName };
      const empty: SyncStatusDto = { state: "off", error: null, url: s.url, branch: s.branch ?? DEFAULT_BRANCH, autoSync: s.autoSync, pushEveryMin: s.pushEveryMin ?? PUSH_EVERY_MIN, machine, base: s.base, runner: null, pending: [], versions: [] };
      if (!s.url) return empty;
      try {
        const c = await compare(s, refresh);
        const r = c.h.manifest.runner;
        return {
          ...empty, state: c.state, pending: summarize(c.changes), runner: r ? { ...r, isMe: r.id === s.machineId } : null,
          versions: c.h.manifest.versions.map((v) => ({ id: v.id, parents: v.parents, machine: v.machine, at: v.at, app: v.app, summary: v.summary, restorable: v.chunks > 0 })).reverse(),
        };
      } catch (e) {
        return { ...empty, state: "error", error: String((e as Error).message ?? e) };
      }
    },
    connect: (i: { url: string; password: string; machineName?: string; token?: string; branch?: string }) => locked(async (): Promise<SyncResultDto> => {
      pendingToken = undefined;
      const url = i.url.trim();
      if (!/^(https:\/\/|ssh:\/\/|git@|file:\/\/|\/)/.test(url) || /^https:\/\/[^/]*@/.test(url)) throw fail("Địa chỉ repo không hợp lệ (dùng https://… hoặc git@…, không kèm mật khẩu)", "invalid_input");
      const branch = i.branch?.trim() || DEFAULT_BRANCH;
      if (!/^[A-Za-z0-9_][A-Za-z0-9._/-]{0,99}$/.test(branch) || /\.\.|\/\/|[/.]$|\.lock$/.test(branch)) throw fail("Tên nhánh không hợp lệ", "invalid_input");
      if (i.password.length < 8) throw fail("Mật khẩu đồng bộ cần ít nhất 8 ký tự", "invalid_input");
      pendingToken = i.token?.trim() || undefined;
      if (await remote.isPublic(url)) throw fail("Repo này đang công khai. Hãy dùng repo riêng tư", "invalid_input");
      const before = await local();
      const s: Local = { ...before, url, branch, machineName: i.machineName?.trim() || before.machineName, base: before.url === url && (before.branch ?? DEFAULT_BRANCH) === branch ? before.base : null };
      const h = await head(s);
      const latest = h.manifest.versions.at(-1);
      if (latest?.chunks) {
        try { unseal(await remote.data(url, latest), i.password); } catch { throw fail("Sai mật khẩu đồng bộ cho dữ liệu đang có trên repo", "invalid_input"); }
      }
      await deps.ports.password.set(i.password);
      if (pendingToken) await deps.ports.token.set(pendingToken);
      else if (before.url !== url) await deps.ports.token.delete();
      pendingToken = undefined;
      await save(s);
      if (!latest) { await push(); return { ok: true, message: "Đã kết nối và đẩy dữ liệu lần đầu" }; }
      return { ok: true, message: "Đã kết nối. Repo đã có dữ liệu: bấm Lấy về hoặc Trộn" };
    }).finally(() => { pendingToken = undefined; }),
    disconnect: () => locked(async () => {
      const s = await local();
      await deps.ports.password.delete();
      await deps.ports.token.delete();
      await rm(file("base.bin"), { force: true });
      await remote.reset();
      cache = null;
      await save({ ...s, url: null, base: null });
    }),
    /** Bật/tắt tự đồng bộ và chu kỳ tự đẩy; chỉ áp dụng cho máy này. */
    setAutoSync: (patch: { autoSync?: boolean; pushEveryMin?: number }) => locked(async () => save({ ...(await local()), ...patch })),
    push: () => locked(push),
    pull: () => locked(async (): Promise<SyncResultDto> => {
      const s = await local();
      const c = await compare(s);
      if (c.state === "diverged") throw fail("Cả hai bên đều có thay đổi: dùng Trộn");
      if (c.state !== "behind") return { ok: true, message: "Đã là bản mới nhất" };
      await take(s, c);
      return { ok: true, message: "Đã lấy bản mới. Bản trước đó được sao lưu trên máy" };
    }),
    /** Bỏ mọi thay đổi chưa đẩy của máy này, lấy nguyên bản mới nhất trên repo. Không đẩy gì lên. */
    discard: () => locked(async (): Promise<SyncResultDto> => {
      const s = await local();
      if (!s.url) throw fail("Chưa kết nối đồng bộ", "invalid_input");
      const c = await compare(s);
      if (!c.latest) throw fail("Trên repo chưa có bản nào để lấy");
      const theirs = await load(s, c.latest);
      await replace(theirs, c.mine, password(), "discard");
      await setBase(s, c.latest.id, theirs);
      return { ok: true, message: "Đã lấy bản trên repo. Dữ liệu vừa bỏ nằm trong bản sao lưu trên máy" };
    }),
    backups: () => backups.list(),
    /** Trộn; còn chỗ cần chọn thì trả danh sách và chưa đổi gì cả. */
    merge: (choices: Record<string, Choice> = {}) => locked(async (): Promise<SyncResultDto> => {
      const s = await local();
      const c = await compare(s);
      if (c.state !== "diverged") throw fail("Không có gì cần trộn");
      const theirs = await load(s, c.latest!);
      const r = mergeSnapshots(deps.tables, c.base ?? {}, c.mine, theirs, choices);
      if (r.conflicts.length) return { ok: false, message: `Còn ${r.conflicts.length} chỗ cần bạn chọn`, conflicts: r.conflicts as SyncConflictDto[] };
      if (await deps.ports.busy()) throw fail("Đang có review chạy hoặc chờ. Đợi xong rồi trộn");
      const a = version(s, s.base ? [s.base] : [], summarize(c.changes));
      const m = version(s, [c.latest!.id, a.id], ["Trộn hai máy", ...summarize(store.changes(c.mine, r.merged))]);
      await publish(s, c.h, [{ v: a, tables: c.mine }, { v: m, tables: r.merged }]);
      await replace(r.merged, c.mine, password(), "merge");
      await setBase(s, m.id, r.merged);
      return { ok: true, message: "Đã trộn và đẩy lên repo" };
    }),
    restore: (id: string) => locked(async (): Promise<SyncResultDto> => {
      const s = await local();
      const c = await compare(s);
      if (c.state === "behind" || c.state === "diverged") throw fail("Lấy hoặc trộn bản mới trước khi khôi phục");
      const v = c.h.manifest.versions.find((x) => x.id === id);
      if (!v) throw fail("Không tìm thấy phiên bản", "invalid_input");
      const tables = await load(s, v);
      await replace(tables, c.mine, password(), "restore");
      const next = version(s, s.base ? [s.base] : [], [`Khôi phục bản ngày ${new Date(v.at).toLocaleString("vi-VN")}`]);
      await publish(s, c.h, [{ v: next, tables }]);
      await setBase(s, next.id, tables);
      return { ok: true, message: "Đã khôi phục. Bản trước đó được sao lưu trên máy" };
    }),
    claimRunner: () => locked(async (): Promise<SyncResultDto> => {
      const s = await local();
      if (!s.url) throw fail("Chưa kết nối đồng bộ", "invalid_input");
      const h = await head(s);
      await publish(s, h, [], { id: s.machineId, name: s.machineName });
      await save({ ...s, runner: true });
      return { ok: true, message: "Máy này giữ quyền tự review và merge" };
    }),
    /** Máy này có được tự review/comment/merge không. `strict` (trước khi merge): không xác nhận được thì coi là không. */
    async isRunner(strict = false): Promise<boolean> {
      const s = await local();
      if (!s.url) return true;
      try {
        const r = (await head(s, strict)).manifest.runner;
        const mine = !r || r.id === s.machineId;
        if (mine !== s.runner) await save({ ...s, runner: mine });
        return mine;
      } catch {
        return strict ? false : s.runner;
      }
    },
    /**
     * Tự đồng bộ khi được bật: máy kia đẩy thì lấy về, máy này đổi thì đẩy lên. Cả hai cùng đổi thì để người dùng trộn.
     * Máy chưa lấy/đẩy lần nào (chưa có gốc chung) không tự làm gì. Lượt đẩy cách bản mới nhất ít nhất một chu kỳ.
     */
    autoSync: () => locked(async () => {
      const s = await local();
      if (!s.url || !s.autoSync || !s.base) return;
      const c = await compare(s);
      if (c.state === "behind" && !(await deps.ports.busy())) await take(s, c);
      else if (c.state === "ahead" && Date.now() - Date.parse(c.latest?.at ?? "1970-01-01") >= (s.pushEveryMin ?? PUSH_EVERY_MIN) * 60_000) await push();
    }),
    ...files,
    ...versions,
  };
}
export type SyncApi = ReturnType<typeof createSyncModule>;
