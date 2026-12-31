import type { SyncDiffDto } from "@mrd/contracts";
import type { SyncTableSpec } from "../../../kernel/sync-table.js";
import { alignIds, HIDDEN, keyOf, sameRow, type Row, type Snapshot } from "./merge.js";

const MAX_ITEMS = 50, MAX_FIELDS = 12, MAX_TEXT = 200;
const text = (v: unknown) => {
  if (v === null || v === undefined || v === "") return "";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s;
};

/** So một phiên bản với dữ liệu đang có trên máy, từng thứ và từng cột, để người dùng đọc. Danh sách dài thì cắt bớt, số đếm vẫn đủ. */
export function describeDiff(specs: SyncTableSpec[], versionIn: Snapshot, mine: Snapshot): SyncDiffDto["groups"] {
  const { theirs: version } = alignIds(specs, mine, versionIn, {});
  const groups: SyncDiffDto["groups"] = [];
  for (const spec of specs.filter((s) => !HIDDEN.has(s.table))) {
    const index = (s: Snapshot) => new Map((s[spec.table] ?? []).map((r) => [keyOf(spec, r), r] as const));
    const V = index(version), M = index(mine);
    const g = { label: spec.label, onlyMine: 0, onlyVersion: 0, changed: 0, items: [] as SyncDiffDto["groups"][number]["items"] };
    for (const key of new Set([...M.keys(), ...V.keys()])) {
      const v = V.get(key), m = M.get(key);
      if (sameRow(spec, v, m)) continue;
      const kind = !v ? "onlyMine" : !m ? "onlyVersion" : "changed";
      g[kind]++;
      if (g.items.length >= MAX_ITEMS) continue;
      const row = (m ?? v)!;
      const title = (spec.title ?? []).map((f) => String(row[f] ?? "")).join(" ").trim().slice(0, 160);
      g.items.push({ title: title || spec.label, kind, fields: v && m ? fields(spec, v, m) : [] });
    }
    if (g.items.length) groups.push(g);
  }
  return groups;
}

function fields(spec: SyncTableSpec, v: Row, m: Row) {
  return [...new Set([...Object.keys(v), ...Object.keys(m)])]
    .filter((f) => !spec.volatile?.includes(f) && !spec.pk.includes(f) && JSON.stringify(v[f] ?? null) !== JSON.stringify(m[f] ?? null))
    .slice(0, MAX_FIELDS)
    .map((f) => ({ name: f, version: text(v[f]), mine: text(m[f]) }));
}
