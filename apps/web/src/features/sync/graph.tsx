import type { SyncStatusDto, SyncVersionDto } from "@mrd/contracts";
import { MoreHorizontal } from "lucide-react";
import { Fragment, useRef, useState, type MouseEvent } from "react";
import { cn } from "@/lib/utils";
import { fmtDate } from "../../kernel/format.js";
import { VersionMenu, type MenuAction } from "./version-menu.js";

/** Dòng của các thay đổi chưa đẩy, nằm trên cùng như "Uncommitted changes". */
export const LOCAL = "local";
const ROW = 32, LANE = 18, DETAIL = 176, COLORS = ["var(--primary)", "#1d9e75", "#d85a30", "#d4537e", "#ba7517"], GRAY = "var(--muted-foreground)";
interface Node { id: string; parents: string[]; machine: { id: string; name: string }; at: string | null; title: string; version: SyncVersionDto | null }

/** Đồ thị phiên bản kiểu git: mỗi máy một làn một màu. Bấm một dòng để mở chi tiết, chuột phải hoặc nút ⋯ để mở menu. */
export function VersionGraph({ s, onAction }: { s: SyncStatusDto; onAction: (action: MenuAction, version: SyncVersionDto | null) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; open: boolean } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const dirty = s.state === "ahead" || s.state === "diverged";
  const nodes: Node[] = [
    ...(dirty ? [{ id: LOCAL, parents: s.base ? [s.base] : [], machine: s.machine, at: null, title: "Thay đổi chưa đẩy", version: null }] : []),
    ...s.versions.map((v) => ({ id: v.id, parents: v.parents, machine: v.machine, at: v.at, title: v.summary[0] ?? "Thay đổi", version: v })),
  ];
  // Làn theo máy, máy có bản cũ nhất nằm trái.
  const machines = [...new Map([...nodes].reverse().map((n) => [n.machine.id, n.machine.name] as const))];
  // Repo đã có bản mới hơn gốc của máy này: thay đổi chưa đẩy đứng làn riêng, để thấy nó tách ra từ đâu.
  const detached = dirty && s.base !== s.versions[0]?.id;
  const lane = (n: Node) => (n.id === LOCAL && detached ? machines.length : machines.findIndex(([id]) => id === n.machine.id));
  const color = (n: Node) => COLORS[lane(n) % COLORS.length]!;
  const row = new Map(nodes.map((n, i) => [n.id, i] as const));
  const opened = open === null ? -1 : (row.get(open) ?? -1);
  const x = (n: Node) => 12 + lane(n) * LANE;
  const y = (i: number) => i * ROW + ROW / 2 + (opened >= 0 && i > opened ? DETAIL : 0);
  const width = 24 + (machines.length - (detached ? 0 : 1)) * LANE;
  const show = (e: MouseEvent, id: string, at: { x: number; y: number }, from: HTMLElement | null) => { e.preventDefault(); opener.current = from; setMenu({ id, ...at, open: true }); };
  const active = menu ? nodes.find((n) => n.id === menu.id) : undefined;

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Màu của từng máy">
        {machines.map(([id, name], i) => <li key={id} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />{name}{id === s.machine.id && " (máy này)"}</li>)}
      </ul>
      <div className="flex border-b pb-1.5 text-xs font-medium text-muted-foreground" aria-hidden="true">
        <span className="flex-none" style={{ width: width + 8 }} /><span className="flex-1">Mô tả</span><span className="hidden w-32 flex-none sm:block">Thời gian</span><span className="hidden w-32 flex-none md:block">Máy</span><span className="hidden w-20 flex-none md:block">Mã</span><span className="w-7 flex-none" />
      </div>
      <div className="max-h-[560px] overflow-y-auto">
        <div className="relative flex">
          <svg width={width} height={nodes.length * ROW + (opened >= 0 ? DETAIL : 0)} className="flex-none" aria-hidden="true">
            {nodes.flatMap((n, i) => n.parents.map((p) => {
              const j = row.get(p);
              if (j === undefined) return null;
              const parent = nodes[j]!, x1 = x(n), x2 = x(parent), y1 = y(i), y2 = y(j), local = n.id === LOCAL;
              // Bản trộn rẽ sang làn cha ngay dưới nó; bản thường đi theo làn của mình rồi mới nhập vào cha.
              const d = x1 === x2 ? `M${x1} ${y1}V${y2}` : n.parents.length > 1 ? `M${x1} ${y1}C${x1} ${y1 + ROW * 0.7} ${x2} ${y1 + ROW * 0.3} ${x2} ${y1 + ROW}V${y2}` : `M${x1} ${y1}V${y2 - ROW}C${x1} ${y2 - ROW * 0.3} ${x2} ${y2 - ROW * 0.7} ${x2} ${y2}`;
              return <path key={`${n.id}-${p}`} d={d} fill="none" strokeWidth="2" stroke={local ? GRAY : color(n.parents.length > 1 ? parent : n)} strokeDasharray={local ? "3 3" : undefined} />;
            }))}
            {nodes.map((n, i) => {
              const hollow = n.id === LOCAL || n.id === s.base;
              const c = n.id === LOCAL || !n.version!.restorable ? GRAY : color(n);
              return <circle key={n.id} cx={x(n)} cy={y(i)} r={hollow ? 4.5 : 4} fill={hollow ? "var(--card)" : c} stroke={c} strokeWidth="2" />;
            })}
          </svg>
          <ul className="min-w-0 flex-1 pl-2">
            {nodes.map((n, i) => {
              const merge = n.parents.length > 1, expanded = i === opened;
              const newest = n.version !== null && n.id === s.versions[0]?.id;
              return (
                <Fragment key={n.id}>
                  <li style={{ height: ROW }} className={cn("flex items-center rounded-md text-[13px] hover:bg-accent", (expanded || (menu?.open && menu.id === n.id)) && "bg-accent")}
                    onContextMenu={(e) => show(e, n.id, { x: e.clientX, y: e.clientY }, e.currentTarget.querySelector("button"))}>
                    <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : n.id)} className="flex h-full min-w-0 flex-1 items-center rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <span className="flex min-w-0 flex-1 items-center gap-1.5 pr-3">
                        {newest && <Ref color={color(n)}>{s.state === "behind" || s.state === "diverged" ? "mới trên repo" : "mới nhất"}</Ref>}
                        {n.version && n.id === s.base && <Ref color={GRAY}>máy này</Ref>}
                        <span className={cn("truncate", merge && "text-muted-foreground", n.id === LOCAL && "font-medium")}>{n.title}{n.id === LOCAL && s.pending.length > 0 && ` (${s.pending.length})`}</span>
                      </span>
                      <span className="hidden w-32 flex-none truncate text-muted-foreground tabular-nums sm:block">{n.at ? fmtDate(n.at) : "–"}</span>
                      <span className="hidden w-32 flex-none truncate pr-2 text-muted-foreground md:block">{n.machine.name}</span>
                      <span className="hidden w-20 flex-none font-mono text-xs text-muted-foreground md:block">{n.version ? n.id.slice(0, 8) : "–"}</span>
                    </button>
                    <button type="button" aria-label={`Hành động: ${n.title}`} aria-haspopup="menu" className="flex size-7 flex-none items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); show(e, n.id, { x: r.left, y: r.bottom }, e.currentTarget); }}><MoreHorizontal className="size-4" /></button>
                  </li>
                  {expanded && <li style={{ height: DETAIL }} className="py-1.5"><Detail node={n} s={s} titleOf={(id) => nodes.find((o) => o.id === id)?.title} /></li>}
                </Fragment>
              );
            })}
          </ul>
        </div>
      </div>
      <VersionMenu at={menu} version={active?.version ?? null} s={s} returnFocus={() => opener.current?.focus()} onClose={() => setMenu((m) => m && { ...m, open: false })}
        onAction={(a) => { if (a === "view") setOpen(menu!.id); else onAction(a, active?.version ?? null); }} />
    </div>
  );
}

/** Nhãn gắn vào một bản, như nhãn nhánh trong git graph. */
const Ref = ({ color, children }: { color: string; children: string }) => (
  <span className="flex flex-none items-center gap-1 rounded border px-1.5 text-[11px] leading-[18px]"><span className="size-1.5 rounded-full" style={{ background: color }} />{children}</span>
);

function Detail({ node, s, titleOf }: { node: Node; s: SyncStatusDto; titleOf: (id: string) => string | undefined }) {
  const v = node.version;
  const changes = v ? v.summary : s.pending;
  const meta: [string, string][] = v
    ? [["Mã", v.id], ["Máy", v.machine.name], ["Thời gian", new Date(v.at).toLocaleString("vi-VN")], ["App", v.app], ["Bản cha", v.parents.map((p) => `${p.slice(0, 8)}${titleOf(p) ? ` (${titleOf(p)})` : ""}`).join(", ") || "không có"]]
    : [["Máy", s.machine.name], ["Dựa trên", s.base?.slice(0, 8) ?? "chưa đồng bộ lần nào"]];
  return (
    <div className="grid h-full gap-x-6 gap-y-2 overflow-y-auto rounded-md bg-muted p-3 text-xs md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <dl className="grid h-fit grid-cols-[72px_minmax(0,1fr)] gap-y-1">{meta.map(([k, t]) => <Fragment key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-words">{t}</dd></Fragment>)}</dl>
      <div className="min-w-0">
        <div className="mb-1 font-medium">Thay đổi</div>
        {changes.length ? <ul className="list-disc space-y-0.5 pl-4">{changes.map((c, i) => <li key={i} className="break-words">{c}</li>)}</ul> : <p className="text-muted-foreground">Không có mô tả.</p>}
        {v && !v.restorable && <p className="mt-2 text-muted-foreground">Dữ liệu bản này đã được dọn (chỉ giữ 10 bản gần nhất), nên không so sánh hay khôi phục được.</p>}
      </div>
    </div>
  );
}
