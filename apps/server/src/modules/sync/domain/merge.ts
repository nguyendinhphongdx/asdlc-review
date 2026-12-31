import type { SyncTableSpec } from "../../../kernel/sync-table.js";

export type Row = Record<string, unknown>;
export type Snapshot = Record<string, Row[]>;
export interface Conflict { id: string; table: string; label: string; title: string; kind: "edit" | "delete"; fields: { name: string; mine: unknown; theirs: unknown }[] }
export type Choice = "mine" | "theirs";

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const fieldsOf = (spec: SyncTableSpec, ...rows: (Row | undefined)[]) => [...new Set(rows.flatMap((r) => (r ? Object.keys(r) : [])))].filter((f) => !spec.volatile?.includes(f) && !spec.pk.includes(f));
export const sameRow = (spec: SyncTableSpec, a?: Row, b?: Row) => (!a || !b ? a === b : fieldsOf(spec, a, b).every((f) => same(a[f], b[f])));
export const keyOf = (spec: SyncTableSpec, r: Row) => JSON.stringify((spec.key ?? spec.pk).map((f) => r[f] ?? null));
const rewrite = (rows: Row[], ids: Map<string, string>) => rows.map((r) => {
  let out = r;
  for (const [f, v] of Object.entries(r)) {
    const to = typeof v === "string" && (f === "id" || f.endsWith("Id")) ? ids.get(v) : undefined;
    if (to) out = { ...out, [f]: to };
  }
  return out;
});

/** Hai máy tạo cùng một thứ (cùng khoá tự nhiên) với id khác nhau: đổi id bên kia theo bên này, ở mọi bảng trỏ tới nó. */
export function alignIds(specs: SyncTableSpec[], mine: Snapshot, theirs: Snapshot, base: Snapshot): { theirs: Snapshot; base: Snapshot } {
  let t = { ...theirs }, b = { ...base };
  for (const spec of specs.filter((s) => s.key)) {
    const ids = new Map<string, string>();
    const local = new Map((mine[spec.table] ?? []).map((r) => [keyOf(spec, r), r] as const));
    for (const r of [...(t[spec.table] ?? []), ...(b[spec.table] ?? [])]) {
      const m = local.get(keyOf(spec, r));
      if (!m) continue;
      for (const f of ["id", ...(spec.sameParent ? [spec.sameParent] : [])]) {
        if (typeof r[f] === "string" && typeof m[f] === "string" && r[f] !== m[f]) ids.set(r[f] as string, m[f] as string);
      }
    }
    if (!ids.size) continue;
    t = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, rewrite(v, ids)]));
    b = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, rewrite(v, ids)]));
  }
  return { theirs: t, base: b };
}

/** Trộn ba bên theo từng bản ghi, từng cột. Chỉ sinh xung đột khi cả hai cùng đổi một thứ người dùng tự sửa. */
export function mergeSnapshots(specs: SyncTableSpec[], baseIn: Snapshot, mine: Snapshot, theirsIn: Snapshot, choices: Record<string, Choice> = {}): { merged: Snapshot; conflicts: Conflict[] } {
  const { theirs, base } = alignIds(specs, mine, theirsIn, baseIn);
  const merged: Snapshot = {};
  const conflicts: Conflict[] = [];
  for (const spec of specs) {
    const index = (s: Snapshot) => new Map((s[spec.table] ?? []).map((r) => [keyOf(spec, r), r] as const));
    const B = index(base), M = index(mine), T = index(theirs);
    const out: Row[] = [];
    for (const key of new Set([...M.keys(), ...T.keys(), ...B.keys()])) {
      const b = B.get(key), m = M.get(key), t = T.get(key);
      const pick = (row: Row | undefined) => { if (row) out.push(row); };
      if (sameRow(spec, m, t)) pick(m);
      else if (sameRow(spec, b, m)) pick(t);
      else if (sameRow(spec, b, t)) pick(m);
      else {
        const id = `${spec.table}:${key}`;
        const newer = () => (String(t?.[spec.time ?? ""] ?? "") > String(m?.[spec.time ?? ""] ?? "") ? "theirs" : "mine");
        const title = (spec.title ?? []).map((f) => String((m ?? t)![f] ?? "")).join(" ").slice(0, 160);
        if (!m || !t) {
          const choice = choices[id];
          if (!spec.ask) pick(m ?? t);
          else if (choice) pick(choice === "mine" ? m : t);
          else { conflicts.push({ id, table: spec.table, label: spec.label, title, kind: "delete", fields: [{ name: "trạng thái", mine: m ? "đã sửa" : "đã xoá", theirs: t ? "đã sửa" : "đã xoá" }] }); pick(m); }
          continue;
        }
        const row: Row = { ...m };
        const clash: Conflict["fields"] = [];
        for (const f of fieldsOf(spec, m, t)) {
          if (same(m[f], t[f]) || (b && same(t[f], b[f]))) continue;
          if (b && same(m[f], b[f])) row[f] = t[f];
          else clash.push({ name: f, mine: m[f], theirs: t[f] });
        }
        if (clash.length) {
          const choice = choices[id] ?? (spec.ask ? undefined : newer());
          if (!choice) conflicts.push({ id, table: spec.table, label: spec.label, title, kind: "edit", fields: clash });
          else if (choice === "theirs") for (const c of clash) row[c.name] = c.theirs;
        }
        pick(row);
      }
    }
    merged[spec.table] = out;
  }
  // Cha bị xoá thì con không còn chỗ đứng (specs đã xếp cha trước con).
  for (const spec of specs) {
    for (const [field, parent] of Object.entries(spec.parents ?? {})) {
      const ids = new Set((merged[parent] ?? []).map((r) => r.id));
      merged[spec.table] = (merged[spec.table] ?? []).filter((r) => ids.has(r[field] as string));
    }
  }
  return { merged, conflicts };
}

export interface Change { table: string; label: string; added: number; changed: number; removed: number; names: string[] }
export function diffSnapshots(specs: SyncTableSpec[], from: Snapshot, to: Snapshot): Change[] {
  const out: Change[] = [];
  for (const spec of specs) {
    const a = new Map((from[spec.table] ?? []).map((r) => [keyOf(spec, r), r] as const));
    const b = new Map((to[spec.table] ?? []).map((r) => [keyOf(spec, r), r] as const));
    const added = [...b.keys()].filter((k) => !a.has(k));
    const changed = [...b.keys()].filter((k) => a.has(k) && !sameRow(spec, a.get(k), b.get(k)));
    const removed = [...a.keys()].filter((k) => !b.has(k));
    if (!added.length && !changed.length && !removed.length) continue;
    const names = spec.title ? [...added, ...changed].slice(0, 3).map((k) => (spec.title ?? []).map((f) => String(b.get(k)![f] ?? "")).join(" ").slice(0, 80)) : [];
    out.push({ table: spec.table, label: spec.label, added: added.length, changed: changed.length, removed: removed.length, names });
  }
  return out;
}

/** Bảng phụ của lượt review và thành viên: không kể riêng cho người dùng. */
export const HIDDEN = new Set(["reviewFinding", "reviewCategoryScore", "runUsage", "memberIdentity"]);

/** Tóm tắt một dòng cho đồ thị: ưu tiên những gì người dùng quan tâm. */
export function summarize(changes: Change[]): string[] {
  return changes.filter((c) => !HIDDEN.has(c.table)).map((c) => `${[c.added && `+${c.added}`, c.changed && `sửa ${c.changed}`, c.removed && `xoá ${c.removed}`].filter(Boolean).join(", ")} ${c.label}${c.names.length ? `: ${c.names.join("; ")}` : ""}`);
}
