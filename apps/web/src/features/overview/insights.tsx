import type { DashboardDto, DashboardTotalsDto, OverviewStats, RepoDto } from "@mrd/contracts";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { CategoryHeat, Funnel, IssueBars, Legend, SEV_GROUPS, SizeScatter, Spark, Timeline } from "./charts.js";

interface Stat { label: string; key: keyof DashboardTotalsDto; show: (v: number) => string; better: "up" | "down" | null; spark?: (number | null)[] }

/** Một dải số duy nhất: giá trị kỳ này, chênh so kỳ trước và đường xu hướng. */
function Stats({ d }: { d: DashboardDto }) {
  const stats: Stat[] = [
    { label: "MR được review", key: "mrs", show: String, better: null, spark: d.buckets.map((b) => b.reviews) },
    { label: "Điểm trung bình", key: "avgScore", show: (v) => String(Math.round(v)), better: "up", spark: d.buckets.map((b) => b.avgScore) },
    { label: "Tỷ lệ đạt", key: "passRate", show: (v) => `${v}%`, better: "up" },
    { label: "Lỗi nặng khi nộp", key: "serious", show: String, better: "down", spark: d.buckets.map((b) => b.findings.high) },
    { label: "Thời gian đến khi merge", key: "leadTimeHours", show: (v) => (v < 48 ? `${Math.round(v)} giờ` : `${Math.round(v / 24)} ngày`), better: "down" },
    { label: "Chi phí AI", key: "costUsd", show: (v) => `$${v.toFixed(2)}`, better: "down" },
  ];
  return (
    <Card className="grid grid-cols-2 gap-px overflow-hidden bg-border py-0 sm:grid-cols-3 xl:grid-cols-6">
      {stats.map((s) => {
        const now = d.totals[s.key], was = d.previous[s.key];
        const diff = now != null && was != null && d.previous.mrs > 0 ? now - was : null;
        const good = diff && s.better ? (diff > 0) === (s.better === "up") : null;
        return (
          <div key={s.key} className="flex flex-col gap-1 bg-card px-4 py-3">
            <span className="text-xs text-muted-foreground">{s.label}</span>
            <span className="text-2xl font-semibold tabular-nums">{now == null ? "–" : s.show(now)}</span>
            <span className={cn("text-xs tabular-nums", good === true ? "text-success-fg" : good === false ? "text-danger-fg" : "text-muted-foreground")}>
              {diff == null ? "chưa có kỳ trước" : Math.abs(diff) < 0.005 ? "bằng kỳ trước" : `${diff > 0 ? "▲" : "▼"} ${s.show(Math.abs(diff))} so kỳ trước`}
            </span>
            {s.spark ? <Spark values={s.spark} /> : <span className="block h-6" />}
          </div>
        );
      })}
    </Card>
  );
}

const TONE = { good: { icon: CircleCheck, cls: "text-success-fg", bg: "bg-success-bg/60" }, bad: { icon: TriangleAlert, cls: "text-danger-fg", bg: "bg-danger-bg/60" }, info: { icon: Info, cls: "text-muted-foreground", bg: "bg-muted" } } as const;

function Panel({ title, hint, legend, children, className }: { title: string; hint?: string; legend?: { label: string; color: string }[]; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("min-w-0 gap-4", className)}>
      <CardHeader><CardTitle>{title}</CardTitle>{hint && <CardDescription>{hint}</CardDescription>}{legend && <Legend items={legend} />}</CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const sevLegend = SEV_GROUPS.map((g) => ({ label: g.label, color: g.color }));
const GRADES = ["A", "B", "C", "D", "F"];

export function Insights({ d, o, repos, passScore, leaders }: { d: DashboardDto; o: OverviewStats; repos: RepoDto[]; passScore: number; leaders?: React.ReactNode }) {
  const repoName = (id: string) => repos.find((r) => r.id === id)?.fullPath.split("/").pop() ?? id;
  const graded = GRADES.map((g) => [g, o.gradeDistribution[g] ?? 0] as const);
  const gradeMax = Math.max(1, ...graded.map(([, n]) => n));
  return (
    <>
      <Stats d={d} />
      {d.totals.mrs === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Chưa có MR nào được review trong khoảng này, nên chưa có gì để vẽ. Thử chọn khoảng thời gian dài hơn.</CardContent></Card>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-3">
            <div className={cn("grid min-w-0", d.insights.length ? "xl:col-span-2" : "xl:col-span-3")}>{leaders}</div>
            {d.insights.length > 0 && (
              <Card className="min-w-0 gap-3">
                <CardHeader><CardTitle>Đáng chú ý trong kỳ</CardTitle></CardHeader>
                <CardContent className="flex flex-1 flex-col">
                  {/* Các nhận xét chia đều chiều cao để hai thẻ cùng hàng trông cân nhau. */}
                  <ul className="flex flex-1 flex-col gap-2.5">
                    {d.insights.map((i) => { const t = TONE[i.tone]; return <li key={i.text} className={cn("flex flex-1 items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm", t.bg)}><t.icon className={cn("size-4 flex-none", t.cls)} aria-hidden="true" />{i.text}</li>; })}
                  </ul>
                </CardContent>
              </Card>
            )}
          </div>

          <Panel title="Diễn biến theo thời gian" legend={[...sevLegend, { label: "MR mở", color: "var(--chart-1)" }, { label: "MR merge", color: "var(--chart-5)" }]}>
            <Timeline d={d} passScore={passScore} />
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-muted-foreground">Xem dạng bảng</summary>
              <div className="mt-2 max-h-64 overflow-auto">
                <table className="w-full tabular-nums">
                  <thead><tr className="text-left text-muted-foreground"><th>Từ ngày</th><th>Lượt review</th><th>Điểm TB</th>{SEV_GROUPS.map((g) => <th key={g.key}>{g.label}</th>)}<th>MR mở</th><th>MR merge</th></tr></thead>
                  <tbody>{d.buckets.map((b) => <tr key={b.start} className="border-t"><td>{b.start}</td><td>{b.reviews}</td><td>{b.avgScore ?? "–"}</td>{SEV_GROUPS.map((g) => <td key={g.key}>{b.findings[g.key]}</td>)}<td>{b.opened}</td><td>{b.merged}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
          </Panel>

          <div className="grid gap-4 xl:grid-cols-3">
            <Panel className="xl:col-span-2" title="MR càng to, điểm ra sao" hint="Mỗi chấm là một MR, bấm để mở review" legend={[{ label: "Không có lỗi nặng", color: "var(--chart-1)" }, { label: "Có blocker/critical", color: "var(--sev-high)" }]}>
              <SizeScatter points={d.points} passScore={passScore} />
              <ul className="mt-3 grid grid-cols-4 gap-2 text-center text-xs">
                {d.sizeBands.map((b) => <li key={b.label} className="rounded-md bg-muted px-2 py-1.5"><div className="text-muted-foreground">{b.label}</div><b className="text-sm tabular-nums">{b.avgScore == null ? "–" : Math.round(b.avgScore)}</b><span className="text-muted-foreground"> · {b.mrs} MR</span></li>)}
              </ul>
            </Panel>
            <Panel title="Chặng đường của MR" hint={`Đạt = từ ${passScore} điểm`}>
              <Funnel funnel={d.funnel} />
              <h4 className="mb-2 mt-5 text-xs font-semibold">Phân bố hạng</h4>
              <ul className="flex h-24 items-end gap-2">
                {graded.map(([g, n]) => (
                  <li key={g} className="flex h-full flex-1 flex-col items-center justify-end gap-1 text-xs">
                    <span className="tabular-nums text-muted-foreground">{n}</span>
                    <span className="w-full max-w-8 rounded-t" style={{ height: `${(n / gradeMax) * 60}%`, background: "var(--chart-1)" }} />
                    <b>{g}</b>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>

          {d.categories.length > 0 && <Panel title="Loại vấn đề theo thời gian" hint="Nhóm nào đang lặp lại, nhóm nào mới nổi lên"><CategoryHeat d={d} /></Panel>}

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Theo thành viên" hint="Khối lượng và loại vấn đề của từng người, xếp theo số MR" legend={sevLegend}>
              <IssueBars rows={d.authors.map((a) => ({ key: a.memberId ?? a.name, label: a.memberId ? <Link to={`/members/${a.memberId}`} className="hover:underline">{a.name}</Link> : a.name, mrs: a.mrs, avgScore: a.avgScore, findings: a.findings }))} />
            </Panel>
            <Panel title="Theo repository" legend={sevLegend}>
              <IssueBars rows={d.repos.map((r) => ({ key: r.repoId, label: repoName(r.repoId), mrs: r.mrs, avgScore: r.avgScore, findings: r.findings }))} />
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
