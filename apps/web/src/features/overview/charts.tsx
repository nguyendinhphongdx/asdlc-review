import type { DashboardBucketDto, DashboardDto, SeverityGroups } from "@mrd/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

export const SEV_GROUPS: { key: keyof SeverityGroups; label: string; color: string }[] = [
  { key: "high", label: "Blocker + Critical", color: "var(--sev-high)" },
  { key: "mid", label: "Major", color: "var(--sev-mid)" },
  { key: "low", label: "Minor + Nit", color: "var(--sev-low)" },
];

/** Vẽ theo đúng bề rộng thật để chữ không bị co giãn theo khung. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => <li key={i.label} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: i.color }} />{i.label}</li>)}
    </ul>
  );
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = x > width / 2;
  return <div role="status" className="pointer-events-none absolute z-10 min-w-44 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md" style={{ top: y, ...(left ? { right: width - x + 12 } : { left: x + 12 }) }}>{children}</div>;
}
const Row = ({ color, label, value }: { color?: string; label: string; value: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 leading-5">
    <span className="flex items-center gap-1.5 text-muted-foreground">{color && <span className="size-2 rounded-sm" style={{ background: color }} />}{label}</span>
    <b className="tabular-nums">{value}</b>
  </div>
);

const niceMax = (v: number) => { if (v <= 4) return 4; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 4, 5, 8, 10].map((m) => m * p).find((m) => m >= v)!; };
/** Cột bo đầu trên, đáy bám trục. */
const bar = (x: number, y: number, w: number, h: number, round: boolean) => {
  const r = round ? Math.min(4, w / 2, h) : 0;
  return `M${x} ${y + h}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y + h}Z`;
};

export function bucketLabel(start: string, g: DashboardDto["granularity"]) {
  const [y, m, d] = start.split("-");
  return g === "month" ? `${m}/${y!.slice(2)}` : `${d}/${m}`;
}
const LEFT = 34, RIGHT = 8;

/** Ba biểu đồ chung một trục thời gian: điểm, góp ý theo mức độ, MR mở/merge. Rê chuột đọc cả ba cùng lúc. */
export function Timeline({ d, passScore }: { d: DashboardDto; passScore: number }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const b = d.buckets;
  const step = b.length ? Math.max(0, width - LEFT - RIGHT) / b.length : 0;
  const cx = (i: number) => LEFT + step * (i + 0.5);
  const every = Math.max(1, Math.ceil(b.length / Math.max(1, Math.floor((width - LEFT) / 52))));
  const SCORE = { top: 22, h: 110 }, SEV = { top: 164, h: 100 }, FLOW = { top: 296, h: 70 };
  const H = FLOW.top + FLOW.h + 24;
  const sevMax = niceMax(Math.max(0, ...b.map((x) => x.findings.high + x.findings.mid + x.findings.low)));
  const flowMax = niceMax(Math.max(0, ...b.flatMap((x) => [x.opened, x.merged])));
  const scored = b.map((x, i) => ({ i, v: x.avgScore })).filter((p): p is { i: number; v: number } => p.v != null);
  const floor = Math.max(0, Math.floor((Math.min(passScore, ...scored.map((p) => p.v)) - 10) / 10) * 10);
  const sy = (v: number) => SCORE.top + ((100 - v) / (100 - floor)) * SCORE.h;
  const line = scored.map((p, n) => `${n ? "L" : "M"}${cx(p.i)} ${sy(p.v)}`).join("");
  const bw = Math.max(2, Math.min(22, step * 0.62)), fw = Math.max(1.5, Math.min(10, step * 0.32));
  const axis = (p: { top: number; h: number }, max: number, title: string) => (
    <g>
      <text x={0} y={p.top - 9} fontSize="12" fontWeight="600" fill="var(--foreground)">{title}</text>
      {[0, max / 2, max].map((t) => <g key={t}><line x1={LEFT} x2={width - RIGHT} y1={p.top + p.h - (t / max) * p.h} y2={p.top + p.h - (t / max) * p.h} stroke="var(--border)" /><text x={LEFT - 6} y={p.top + p.h - (t / max) * p.h + 3.5} textAnchor="end" fontSize="10.5" fill="var(--muted-foreground)">{Math.round(t)}</text></g>)}
    </g>
  );
  const h = hover == null ? null : b[hover]!;
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="Điểm trung bình, góp ý theo mức độ và số MR theo thời gian" className="block touch-none"
          onPointerLeave={() => setHover(null)} onPointerMove={(e) => { const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - LEFT) / step); setHover(i >= 0 && i < b.length ? i : null); }}>
          <defs><linearGradient id="score-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--chart-1)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--chart-1)" stopOpacity="0" /></linearGradient></defs>
          {hover != null && <rect x={LEFT + step * hover} y={8} width={step} height={H - 30} fill="var(--muted)" rx="4" />}
          <text x={0} y={SCORE.top - 9} fontSize="12" fontWeight="600" fill="var(--foreground)">Điểm trung bình</text>
          {[floor, passScore, 100].map((t) => <g key={t}><line x1={LEFT} x2={width - RIGHT} y1={sy(t)} y2={sy(t)} stroke={t === passScore ? "var(--muted-foreground)" : "var(--border)"} strokeDasharray={t === passScore ? "3 4" : undefined} /><text x={LEFT - 6} y={sy(t) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--muted-foreground)">{t}</text></g>)}
          <text x={width - RIGHT} y={SCORE.top - 9} textAnchor="end" fontSize="10.5" fill="var(--muted-foreground)">┄ ngưỡng đạt {passScore}</text>
          {scored.length > 1 && <path d={`${line}L${cx(scored.at(-1)!.i)} ${sy(floor)}L${cx(scored[0]!.i)} ${sy(floor)}Z`} fill="url(#score-fill)" />}
          <path d={line} fill="none" stroke="var(--chart-1)" strokeWidth="2" strokeLinejoin="round" />
          {scored.map((p) => <circle key={p.i} cx={cx(p.i)} cy={sy(p.v)} r={hover === p.i ? 5 : 3.5} fill="var(--chart-1)" stroke="var(--card)" strokeWidth="2" />)}

          {axis(SEV, sevMax, "Góp ý theo mức độ (lần review đầu)")}
          {b.map((x, i) => {
            let base = SEV.top + SEV.h;
            const parts = SEV_GROUPS.filter((g) => x.findings[g.key] > 0);
            return parts.map((g, n) => {
              const hh = (x.findings[g.key] / sevMax) * SEV.h;
              base -= hh;
              return <path key={g.key + x.start} d={bar(cx(i) - bw / 2, base, bw, Math.max(1, hh - (n ? 2 : 0)), n === parts.length - 1)} fill={g.color} />;
            });
          })}

          {axis(FLOW, flowMax, "MR mở và merge")}
          {b.map((x, i) => (
            <g key={x.start}>
              {x.opened > 0 && <path d={bar(cx(i) - fw - 1, FLOW.top + FLOW.h - (x.opened / flowMax) * FLOW.h, fw, (x.opened / flowMax) * FLOW.h, true)} fill="var(--chart-1)" />}
              {x.merged > 0 && <path d={bar(cx(i) + 1, FLOW.top + FLOW.h - (x.merged / flowMax) * FLOW.h, fw, (x.merged / flowMax) * FLOW.h, true)} fill="var(--chart-5)" />}
              {i % every === 0 && <text x={cx(i)} y={H - 6} textAnchor="middle" fontSize="10.5" fill="var(--muted-foreground)">{bucketLabel(x.start, d.granularity)}</text>}
            </g>
          ))}
        </svg>
      )}
      {h && hover != null && <TimelineTip b={h} x={cx(hover)} width={width} g={d.granularity} />}
    </div>
  );
}

function TimelineTip({ b, x, width, g }: { b: DashboardBucketDto; x: number; width: number; g: DashboardDto["granularity"] }) {
  return (
    <Tooltip x={x} y={24} width={width}>
      <div className="mb-1 font-semibold">{g === "week" ? "Tuần từ " : g === "month" ? "Tháng " : "Ngày "}{bucketLabel(b.start, g)}</div>
      <Row color="var(--chart-1)" label="Điểm TB" value={b.avgScore ?? "–"} />
      <Row label="Lượt review" value={b.reviews} />
      {SEV_GROUPS.map((s) => <Row key={s.key} color={s.color} label={s.label} value={b.findings[s.key]} />)}
      <Row color="var(--chart-1)" label="MR mở" value={b.opened} />
      <Row color="var(--chart-5)" label="MR merge" value={b.merged} />
    </Tooltip>
  );
}

/** Mỗi chấm một MR: cỡ thay đổi (thang log) và điểm lần đầu; chấm đỏ còn lỗi nặng. */
export function SizeScatter({ points, passScore }: { points: DashboardDto["points"]; passScore: number }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const nav = useNavigate();
  const H = 250, top = 10, bottom = 34;
  const lo = 1, hi = Math.max(1000, ...points.map((p) => p.lines));
  const floor = Math.max(0, Math.floor((Math.min(passScore, ...points.map((p) => p.score)) - 5) / 10) * 10);
  const px = (v: number) => LEFT + (Math.log10(Math.max(lo, v)) / Math.log10(hi)) * (width - LEFT - RIGHT - 8);
  const py = (v: number) => top + ((100 - v) / (100 - floor)) * (H - top - bottom);
  const p = hover == null ? null : points[hover]!;
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="Cỡ thay đổi và điểm của từng MR" className="block">
          {[floor, passScore, 100].map((t) => <g key={t}><line x1={LEFT} x2={width - RIGHT} y1={py(t)} y2={py(t)} stroke={t === passScore ? "var(--muted-foreground)" : "var(--border)"} strokeDasharray={t === passScore ? "3 4" : undefined} /><text x={LEFT - 6} y={py(t) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--muted-foreground)">{t}</text></g>)}
          {[10, 50, 200, 500, 1000, 5000, 20000].filter((t) => t <= hi).map((t) => <text key={t} x={px(t)} y={H - 18} textAnchor="middle" fontSize="10.5" fill="var(--muted-foreground)">{t.toLocaleString("vi-VN")}</text>)}
          <text x={(width + LEFT) / 2} y={H - 2} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)">Số dòng thay đổi (thang log)</text>
          {points.map((x, i) => (
            <g key={x.runId} tabIndex={0} role="link" aria-label={`!${x.iid} ${x.title}: ${x.lines} dòng, ${x.score} điểm`} className="cursor-pointer outline-none"
              onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              onClick={() => nav(`/reviews/${x.runId}`)} onKeyDown={(e) => { if (e.key === "Enter") nav(`/reviews/${x.runId}`); }}>
              <circle cx={px(x.lines)} cy={py(x.score)} r="10" fill="transparent" />
              <circle cx={px(x.lines)} cy={py(x.score)} r={hover === i ? 7 : 5} fill={x.serious ? "var(--sev-high)" : "var(--chart-1)"} fillOpacity={hover === i ? 1 : 0.75} stroke="var(--card)" strokeWidth="2" />
            </g>
          ))}
        </svg>
      )}
      {p && (
        <Tooltip x={px(p.lines)} y={Math.min(py(p.score), H - 100)} width={width}>
          <div className="mb-1 max-w-60 truncate font-semibold">!{p.iid} {p.title}</div>
          <Row label="Tác giả" value={p.author} />
          <Row label="Dòng đổi" value={p.lines.toLocaleString("vi-VN")} />
          <Row label="Điểm lần đầu" value={p.score} />
          <Row label="Lỗi nặng" value={p.serious} />
        </Tooltip>
      )}
    </div>
  );
}

/** Loại vấn đề nào dồn vào thời điểm nào: một màu, đậm dần theo số lượng. */
export function CategoryHeat({ d }: { d: DashboardDto }) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...d.categories.flatMap((c) => c.counts));
  const every = Math.max(1, Math.ceil(d.buckets.length / 8));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        {d.categories.map((c) => (
          <div key={c.category} className="flex items-center gap-2">
            <span className="w-40 flex-none truncate text-xs text-muted-foreground" title={c.name}>{c.name}</span>
            <div className="grid min-w-0 flex-1 gap-0.5" style={{ gridTemplateColumns: `repeat(${c.counts.length}, minmax(0, 1fr))` }}>
              {c.counts.map((n, i) => {
                const text = `${c.name} · ${bucketLabel(d.buckets[i]!.start, d.granularity)}: ${n}`;
                return <span key={i} title={text} onPointerEnter={() => setHover(text)} onPointerLeave={() => setHover(null)} className="h-6 rounded-[3px]" style={{ background: n ? `color-mix(in oklab, var(--chart-1) ${25 + (n / max) * 75}%, var(--card))` : "var(--muted)" }} />;
              })}
            </div>
            <b className="w-8 flex-none text-right text-xs tabular-nums">{c.total}</b>
          </div>
        ))}
        <div className="flex gap-2">
          <span className="w-40 flex-none" />
          <div className="grid min-w-0 flex-1 gap-0.5" style={{ gridTemplateColumns: `repeat(${d.buckets.length}, minmax(0, 1fr))` }}>
            {d.buckets.map((b, i) => <span key={b.start} className="whitespace-nowrap text-[10.5px] text-muted-foreground">{i % every === 0 ? bucketLabel(b.start, d.granularity) : ""}</span>)}
          </div>
          <span className="w-8 flex-none" />
        </div>
      </div>
      <p aria-live="polite" className="h-4 text-xs text-muted-foreground">{hover ?? "Ô càng đậm càng nhiều góp ý. Rê chuột để xem số."}</p>
    </div>
  );
}

/** Số MR còn lại sau mỗi chặng. */
export function Funnel({ funnel }: { funnel: DashboardDto["funnel"] }) {
  const steps = [["Đã review", funnel.reviewed], ["Đạt ngay lần đầu", funnel.passedFirst], ["Đạt sau khi sửa", funnel.passedFinal], ["Đạt và đã merge", funnel.merged]] as const;
  return (
    <ol className="flex flex-col gap-3">
      {steps.map(([label, n]) => {
        const pct = funnel.reviewed ? Math.round((n / funnel.reviewed) * 100) : 0;
        return (
          <li key={label}>
            <div className="mb-1 flex justify-between text-xs"><span className="text-muted-foreground">{label}</span><span className="tabular-nums"><b>{n}</b> · {pct}%</span></div>
            <div className="h-3 rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: "var(--chart-1)" }} /></div>
          </li>
        );
      })}
    </ol>
  );
}

/** Thanh ngang: dài theo số góp ý, chia theo mức độ; kèm số MR và điểm. */
export function IssueBars({ rows }: { rows: { key: string; label: ReactNode; mrs: number; avgScore: number | null; findings: SeverityGroups }[] }) {
  const sum = (f: SeverityGroups) => f.high + f.mid + f.low;
  const max = Math.max(1, ...rows.map((r) => sum(r.findings)));
  return (
    <ul className="flex flex-col gap-2.5">
      <li className="flex gap-3 text-[11px] text-muted-foreground" aria-hidden="true"><span className="w-32 flex-none" /><span className="flex-1">Góp ý</span><span className="w-12 flex-none text-right">MR</span><span className="w-12 flex-none text-right">Điểm</span></li>
      {rows.map((r) => (
        <li key={r.key} className="flex items-center gap-3 text-[13px]">
          <span className="w-32 flex-none truncate">{r.label}</span>
          <span className="flex min-w-0 flex-1 items-center gap-2" title={SEV_GROUPS.map((g) => `${g.label}: ${r.findings[g.key]}`).join(" · ")}>
            <span className="flex h-3 gap-0.5" style={{ width: `${(sum(r.findings) / max) * 85}%` }}>
              {SEV_GROUPS.map((g) => (r.findings[g.key] ? <span key={g.key} className="h-full first:rounded-l-sm last:rounded-r-sm" style={{ flexGrow: r.findings[g.key], background: g.color }} /> : null))}
            </span>
            <span className="text-xs tabular-nums text-muted-foreground">{sum(r.findings)}</span>
          </span>
          <span className="w-12 flex-none text-right tabular-nums text-muted-foreground">{r.mrs}</span>
          <b className="w-12 flex-none text-right tabular-nums">{r.avgScore == null ? "–" : Math.round(r.avgScore)}</b>
        </li>
      ))}
    </ul>
  );
}

export function Spark({ values }: { values: (number | null)[] }) {
  const pts = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v != null);
  if (pts.length < 2) return <span className="block h-6" />;
  const lo = Math.min(...pts.map((p) => p.v)), span = Math.max(...pts.map((p) => p.v)) - lo || 1;
  const d = pts.map((p, n) => `${n ? "L" : "M"}${((p.i / (values.length - 1)) * 100).toFixed(1)} ${(22 - ((p.v - lo) / span) * 20).toFixed(1)}`).join("");
  return <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="h-6 w-full" aria-hidden="true"><path d={d} fill="none" stroke="var(--chart-1)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" /></svg>;
}
