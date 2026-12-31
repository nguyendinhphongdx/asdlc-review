import { Prisma } from "@prisma/client";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import { createDb, type Db } from "../../kernel/db.js";
import { run } from "../../kernel/exec.js";
import { createSyncModule, type SyncApi } from "../../modules/sync/index.js";
import { SYNC_TABLES } from "../adapters/sync.js";

/** Test soi thẳng dữ liệu của nhiều module để so hai máy. */
type Table = Record<"create" | "delete" | "findMany" | "findUnique" | "update", (a?: unknown) => Promise<any>>;
const t = (db: Db, name: string) => (db as unknown as Record<string, Table>)[name]!;
const SERVER_DIR = fileURLToPath(new URL("../../..", import.meta.url));
/** Cố ý không đồng bộ: bí mật, việc đang chờ, nhật ký và cache của từng máy. */
const LOCAL_ONLY = ["Secret", "QueueJob", "WebhookEvent", "DesignMapCache"];

describe("đồng bộ", () => {
  let tmp: string, remote: string;
  const machines: { db: Db; sync: SyncApi }[] = [];
  const machine = async (name: string) => {
    const db = createDb(`file:${path.join(tmp, `${name}.db`)}`);
    await run("npx", ["--no-install", "prisma", "db", "push", "--skip-generate", "--schema", "prisma/schema"], { cwd: SERVER_DIR, env: { DATABASE_URL: `file:${path.join(tmp, `${name}.db`)}` }, timeoutMs: 120_000 });
    let secret: string | undefined;
    const sync = createSyncModule({ db, tables: SYNC_TABLES, dir: () => path.join(tmp, name), appVersion: "1.0.0", hostName: name, ports: { token: { get: () => undefined, set: async () => undefined, delete: async () => undefined }, password: { get: () => secret, set: async (v) => { secret = v; }, delete: async () => { secret = undefined; } }, auth: () => ({ secrets: [] }), busy: async () => false, applied: () => undefined } });
    machines.push({ db, sync });
    return { db, sync };
  };
  before(async () => {
    tmp = mkdtempSync(path.join(tmpdir(), "mrd-sync-"));
    remote = path.join(tmp, "remote.git");
    await run("git", ["init", "--bare", "--quiet", remote]);
  });
  after(async () => {
    for (const m of machines) await m.db.$disconnect();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("mọi bảng trong schema đều được đồng bộ hoặc nằm trong danh sách cố ý bỏ", () => {
    const synced = SYNC_TABLES.map((t) => t.table.toLowerCase());
    const missing = Prisma.dmmf.datamodel.models.map((m) => m.name).filter((n) => !synced.includes(n.toLowerCase()) && !LOCAL_ONLY.includes(n));
    assert.deepEqual(missing, []);
  });

  it("hai máy: đẩy, lấy, cùng sửa rồi trộn, chỉ hỏi chỗ trùng, giữ quyền chạy một máy", async () => {
    const a = await machine("a"), b = await machine("b");
    const password = "mat-khau-dong-bo";
    const repoA = await t(a.db, "repository").create({ data: { platform: "gitlab", fullPath: "g/p", webUrl: "u" } });
    await t(a.db, "setting").create({ data: { key: "passScore", value: "70" } });
    await t(a.db, "setting").create({ data: { key: "workDir", value: '"/may-a"' } });
    await a.sync.connect({ url: remote, password });
    assert.equal((await a.sync.status()).state, "synced");

    await assert.rejects(b.sync.connect({ url: remote, password: "sai-mat-khau" }), /Sai mật khẩu/);
    await b.sync.connect({ url: remote, password });
    assert.equal((await b.sync.status()).state, "behind");
    await b.sync.pull();
    assert.equal((await t(b.db, "repository").findMany()).length, 1);
    assert.equal(await t(b.db, "setting").findUnique({ where: { key: "workDir" } }), null, "cài đặt riêng của máy không đi theo");
    assert.equal(await b.sync.isRunner(), false);
    assert.equal(await a.sync.isRunner(), true);

    // Cả hai cùng thêm MR !1 (id khác nhau), mỗi bên một lượt review, và cùng đổi điểm đạt.
    const mr = { repositoryId: repoA.id, iid: 1, title: "MR", webUrl: "u", sourceBranch: "s", targetBranch: "t", authorUsername: "x", state: "opened", openedAt: new Date("2026-01-01") };
    for (const [m, sha, score] of [[a, "h1", "75"], [b, "h2", "80"]] as const) {
      const rec = await t(m.db, "mergeRequest").create({ data: mr });
      await t(m.db, "reviewRun").create({ data: { mergeRequestId: rec.id, trigger: "manual", headSha: sha, status: "succeeded" } });
      await t(m.db, "setting").update({ where: { key: "passScore" }, data: { value: score } });
    }
    await a.sync.push();
    await assert.rejects(b.sync.push(), /bản mới hơn/);
    assert.equal((await b.sync.status(true)).state, "diverged");
    const ask = await b.sync.merge();
    assert.equal(ask.ok, false);
    assert.deepEqual(ask.conflicts!.map((c) => [c.label, c.title]), [["cài đặt", "passScore"]]);
    assert.equal((await t(b.db, "reviewRun").findMany()).length, 1, "chưa chọn thì chưa đổi gì");
    const done = await b.sync.merge({ [ask.conflicts![0]!.id]: "theirs" });
    assert.equal(done.ok, true);
    assert.equal((await t(b.db, "mergeRequest").findMany()).length, 1, "cùng một MR gộp làm một");
    assert.equal((await t(b.db, "reviewRun").findMany()).length, 2);
    assert.equal((await t(b.db, "setting").findUnique({ where: { key: "passScore" } }))!.value, "75");

    await a.sync.pull();
    assert.equal((await t(a.db, "reviewRun").findMany()).length, 2);
    assert.equal((await a.sync.status()).state, "synced");
    const s = await a.sync.status();
    assert.equal(s.versions[0]!.parents.length, 2, "bản trộn có hai cha để vẽ đồ thị");

    // Tự lấy khi máy này không đổi gì; cả hai cùng đổi thì không tự làm.
    await t(b.db, "setting").create({ data: { key: "skipDrafts", value: "true" } });
    await b.sync.push();
    await a.sync.autoSync();
    assert.equal((await a.sync.status()).state, "synced");
    assert.ok(await t(a.db, "setting").findUnique({ where: { key: "skipDrafts" } }));
    // Một bên xoá, một bên sửa cùng một thứ: phải hỏi.
    await t(a.db, "setting").delete({ where: { key: "skipDrafts" } });
    await t(b.db, "setting").update({ where: { key: "skipDrafts" }, data: { value: "false" } });
    await b.sync.push();
    await a.sync.autoSync();
    assert.equal((await a.sync.status(true)).state, "diverged");
    const del = await a.sync.merge();
    assert.deepEqual(del.conflicts!.map((c) => c.kind), ["delete"]);
    await a.sync.merge({ [del.conflicts![0]!.id]: "theirs" });
    assert.equal((await t(a.db, "setting").findUnique({ where: { key: "skipDrafts" } }))!.value, "false");
    await b.sync.autoSync();

    // Bỏ thay đổi máy này: lấy đúng bản trên repo; bản vừa bỏ lấy lại được mà không đè máy kia.
    await t(a.db, "setting").create({ data: { key: "maxBudgetUsd", value: "9" } });
    await t(b.db, "setting").create({ data: { key: "repoRules", value: "false" } });
    await b.sync.push();
    await a.sync.discard();
    assert.equal(await t(a.db, "setting").findUnique({ where: { key: "maxBudgetUsd" } }), null);
    assert.equal((await a.sync.status(true)).state, "synced");
    const saved = (await a.sync.backups()).find((x) => x.reason === "discard")!;
    await a.sync.restoreBackup(saved.name);
    assert.ok(await t(a.db, "setting").findUnique({ where: { key: "maxBudgetUsd" } }));
    assert.equal((await a.sync.status(true)).state, "diverged");
    await assert.rejects(a.sync.push(), /bản mới hơn/);
    await a.sync.discard();
    await assert.rejects(a.sync.restoreBackup("../state.json"), /Không tìm thấy/);

    // Chu kỳ tự đẩy chọn được: chưa đủ thời gian thì chờ, đủ rồi thì đẩy; đổi chu kỳ không đụng công tắc tự đồng bộ.
    await a.sync.setAutoSync({ autoSync: true });
    assert.equal((await a.sync.status()).pushEveryMin, 10, "mặc định 10 phút");
    await a.sync.setAutoSync({ pushEveryMin: 30 });
    assert.deepEqual([(await a.sync.status()).autoSync, (await a.sync.status()).pushEveryMin], [true, 30]);
    await t(a.db, "setting").create({ data: { key: "maxBudgetUsd", value: "5" } });
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 20 * 60_000;
      await a.sync.autoSync();
      assert.equal((await a.sync.status(true)).state, "ahead", "mới 20 phút thì chưa đẩy");
      Date.now = () => realNow() + 31 * 60_000;
      await a.sync.autoSync();
      assert.equal((await a.sync.status(true)).state, "synced");
    } finally { Date.now = realNow; }

    // So một bản cũ với máy này và xuất riêng bản đó: không đổi gì trên máy hay repo.
    await t(a.db, "setting").update({ where: { key: "maxBudgetUsd" }, data: { value: "6" } });
    const now = await a.sync.status(true);
    assert.equal(now.base, now.versions[0]!.id);
    const settings = (await a.sync.diffVersion(now.versions[0]!.id)).groups;
    assert.deepEqual(settings.map((g) => [g.label, g.changed, g.onlyMine, g.onlyVersion]), [["cài đặt", 1, 0, 0]]);
    assert.deepEqual(settings[0]!.items[0]!.fields.filter((f) => f.name === "value"), [{ name: "value", version: "5", mine: "6" }]);
    const first = now.versions.at(-1)!.id;
    assert.ok((await a.sync.diffVersion(first)).groups.some((g) => g.label === "lượt review" && g.onlyMine === 2));
    await assert.rejects(a.sync.diffVersion("khong-co"), /Không tìm thấy/);
    await assert.rejects(a.sync.exportVersion(first, "ngan"), /ít nhất 8/);
    const e = await machine("e");
    await e.sync.importFile(await a.sync.exportVersion(first, "mat-khau-file"), "mat-khau-file");
    assert.deepEqual([(await t(e.db, "repository").findMany()).length, (await t(e.db, "reviewRun").findMany()).length], [1, 0]);
    assert.equal((await a.sync.status(true)).versions.length, now.versions.length);

    // Khôi phục bản đầu rồi chuyển quyền chạy.
    await a.sync.restore(s.versions.at(-1)!.id);
    assert.equal((await t(a.db, "reviewRun").findMany()).length, 0);
    await b.sync.pull();
    await b.sync.claimRunner();
    assert.equal(await a.sync.isRunner(true), false);

    // Cùng repo, khác nhánh là một kho riêng.
    const d = await machine("d");
    await d.sync.connect({ url: remote, password: "mat-khau-khac", branch: "may-rieng" });
    assert.equal((await d.sync.status()).versions.length, 1);
    await assert.rejects(d.sync.connect({ url: remote, password, branch: "../x" }), /Tên nhánh/);

    // Xuất ra file rồi nhập lại ở máy thứ ba.
    const c = await machine("c");
    await c.sync.importFile(await a.sync.exportFile("mat-khau-file"), "mat-khau-file");
    assert.equal((await t(c.db, "repository").findMany()).length, 1);
  });
});
