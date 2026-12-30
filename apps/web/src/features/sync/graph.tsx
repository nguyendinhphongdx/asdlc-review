import type { SyncVersionDto } from "@mrd/contracts";
import { cn } from "@/lib/utils";

const ROW = 56, LANE = 22, COLORS = ["var(--primary)", "#1d9e75", "#d85a30", "#d4537e", "#ba7517"];

/** Đồ thị phiên bản kiểu git: mỗi máy một làn một màu, đường nối tới các bản cha. `versions` xếp mới nhất trước. */
export function VersionGraph({ versions, selected, onSelect, tag }: { versions: SyncVersionDto[]; selected: string; onSelect: (id: string) => void; tag: (v: SyncVersionDto, index: number) => React.ReactNode }) {
  // Làn theo máy, máy có bản cũ nhất nằm trái.
  const machines = [...new Set([...versions].reverse().map((v) => v.machine.id))];
  const row = new Map(versions.map((v, i) => [v.id, i] as const));
  const x = (v: SyncVersionDto) => 12 + machines.indexOf(v.machine.id) * LANE;
  const y = (i: number) => i * ROW + ROW / 2;
  const color = (v: SyncVersionDto) => COLORS[machines.indexOf(v.machine.id) % COLORS.length]!;
  return (
    <div className="flex">
      <svg width={24 + (machines.length - 1) * LANE} height={versions.length * ROW} className="flex-none" aria-hidden="true">
        {versions.flatMap((v, i) => v.parents.map((p) => {
          const j = row.get(p);
          if (j === undefined) return null;
          const parent = versions[j]!, x1 = x(v), x2 = x(parent), y1 = y(i), y2 = y(j);
          // Đi thẳng theo làn của con rồi mới bẻ sang làn cha ở ngay trên bản cha.
          return <path key={`${v.id}-${p}`} d={x1 === x2 ? `M${x1} ${y1} V${y2}` : `M${x1} ${y1} V${y2 - ROW / 2} Q${x1} ${y2} ${x2} ${y2}`} fill="none" strokeWidth="2" stroke={color(x1 >= x2 ? v : parent)} />;
        }))}
        {versions.map((v, i) => <circle key={v.id} cx={x(v)} cy={y(i)} r={v.id === selected ? 7 : 5} fill={color(v)} stroke="var(--card)" strokeWidth="2" />)}
      </svg>
      <ul className="min-w-0 flex-1">
        {versions.map((v, i) => (
          <li key={v.id} style={{ height: ROW }}>
            <button type="button" onClick={() => onSelect(v.id)} aria-pressed={v.id === selected} className={cn("flex h-full w-full flex-col justify-center rounded-md px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring", v.id === selected && "bg-accent")}>
              <span className="flex w-full min-w-0 items-center gap-2"><span className="truncate text-[13.5px] font-medium">{v.summary[0] ?? "Thay đổi"}</span>{tag(v, i)}</span>
              <span className="truncate text-xs text-muted-foreground">{v.machine.name} · {new Date(v.at).toLocaleString("vi-VN")}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
