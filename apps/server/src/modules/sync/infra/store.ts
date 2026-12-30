import type { Db } from "../../../kernel/db.js";
import type { SyncTableSpec } from "../../../kernel/sync-table.js";
import { diffSnapshots, keyOf, sameRow, type Row, type Snapshot } from "../domain/merge.js";

interface Delegate {
  findMany(): Promise<Row[]>;
  create(a: { data: Row }): Promise<unknown>;
  updateMany(a: { where: Row; data: Row }): Promise<unknown>;
  deleteMany(a: { where: Row }): Promise<unknown>;
}
const delegate = (client: unknown, table: string) => (client as Record<string, Delegate>)[table]!;
const where = (spec: SyncTableSpec, r: Row) => Object.fromEntries(spec.pk.map((f) => [f, r[f]]));

export function createStore(db: Db, specs: SyncTableSpec[]) {
  return {
    /** Toàn bộ dữ liệu đồng bộ ở dạng JSON thuần (ngày thành chuỗi ISO), sắp ổn định. */
    async dump(client: unknown = db): Promise<Snapshot> {
      const out: Snapshot = {};
      for (const spec of specs) {
        const rows = (await delegate(client, spec.table).findMany()).filter((r) => !spec.skip?.includes(String(r[spec.pk[0]!])));
        out[spec.table] = (JSON.parse(JSON.stringify(rows)) as Row[]).sort((a, b) => keyOf(spec, a).localeCompare(keyOf(spec, b)));
      }
      return out;
    },
    /** Đưa DB về đúng `target` trong một transaction: chỉ đụng những dòng khác, không xoá-ghi lại tất cả. */
    async apply(target: Snapshot): Promise<void> {
      await db.$transaction(async (tx) => {
        const before = await this.dump(tx);
        const byPk = (spec: SyncTableSpec, rows: Row[]) => new Map(rows.map((r) => [JSON.stringify(spec.pk.map((f) => r[f])), r] as const));
        for (const spec of [...specs].reverse()) {
          const next = byPk(spec, target[spec.table] ?? []);
          for (const [k, r] of byPk(spec, before[spec.table] ?? [])) if (!next.has(k)) await delegate(tx, spec.table).deleteMany({ where: where(spec, r) });
        }
        // Đọc lại sau khi xoá: xoá cha (vd MR đổi id khi trộn) kéo theo con, con vẫn cần thì phải tạo lại.
        const now = await this.dump(tx);
        for (const spec of specs) {
          const have = byPk(spec, now[spec.table] ?? []);
          for (const [k, r] of byPk(spec, target[spec.table] ?? [])) {
            const old = have.get(k);
            if (!old) await delegate(tx, spec.table).create({ data: r });
            else if (!sameRow(spec, old, r)) await delegate(tx, spec.table).updateMany({ where: where(spec, r), data: r });
          }
        }
      }, { timeout: 120_000, maxWait: 10_000 });
    },
    changes: (from: Snapshot, to: Snapshot) => diffSnapshots(specs, from, to),
  };
}
export type Store = ReturnType<typeof createStore>;
