import type { MemberMonthDto, MemberStatsDto } from "@mrd/contracts";
import { AreaChart } from "@/components/ui/area-chart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tip } from "@/kernel/tip";
import { fmtScore } from "../../kernel/format.js";

const label = (month: string) => `T${Number(month.slice(5))}/${month.slice(2, 4)}`;
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "—");
const fmtHours = (h: number | null) => (h === null ? "—" : h < 1 ? "dưới 1 giờ" : h < 48 ? `${Math.round(h)} giờ` : `${Math.round((h / 24) * 10) / 10} ngày`);

/** Năm con số của một người, mỗi số kèm bằng chứng (đếm được) và mức chung của cả nhóm. */
export function StatStrip({ stats: s, team: t }: { stats: MemberStatsDto; team: MemberStatsDto }) {
  const items = [
    { name: "MR đã review", value: String(s.mrs), proof: `${s.merged} đã merge`, team: null, tip: "MR có ít nhất một lần review thành công trong 180 ngày" },
    { name: "Đạt tốt ngay lần nộp", value: pct(s.good, s.scored), proof: `${s.good}/${s.scored} MR từ 80 điểm`, team: pct(t.good, t.scored), tip: "Lần review đầu đạt hạng B trở lên" },
    { name: "Phải review lại", value: pct(s.reReviewed, s.mrs), proof: `${s.reReviewed}/${s.mrs} MR`, team: pct(t.reReviewed, t.mrs), tip: "Đã đổi code rồi review thêm vòng; chạy lại trên cùng commit không tính" },
    { name: "Thời gian tới khi merge", value: fmtHours(s.medianHoursToMerge), proof: `trung vị của ${s.merged} MR`, team: fmtHours(t.medianHoursToMerge), tip: "Từ lúc mở MR tới lúc merge; gồm cả thời gian chờ người review" },
    { name: "Điểm lúc nộp", value: fmtScore(s.avgScore), proof: `trung bình ${s.scored} MR`, team: fmtScore(t.avgScore), tip: "Điểm của lần review đầu tiên" },
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((i) => (
        <div key={i.name} className="min-w-0">
          <dt className="text-[13px] text-muted-foreground"><Tip text={i.tip}><span tabIndex={0} className="cursor-help underline decoration-dotted underline-offset-4">{i.name}</span></Tip></dt>
          <dd className="mt-0.5 text-xl font-semibold tabular-nums">{i.value}</dd>
          <dd className="text-xs text-muted-foreground">{i.proof}{i.team && <span className="block">Cả nhóm: {i.team}</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Cột chồng: phần đạt tốt (màu) trên tổng số MR mỗi tháng. */
function CountBars({ months }: { months: MemberMonthDto[] }) {
  const max = Math.max(1, ...months.map((m) => m.mrs));
  return (
    <div>
      <div className="flex h-40 items-end gap-3 border-b">
        {months.map((m) => (
          <Tip key={m.month} text={`${label(m.month)}: ${m.mrs} MR, ${m.good} đạt tốt ngay lần nộp`}>
            <div tabIndex={0} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {m.mrs > 0 && <span className="mb-1 text-xs font-semibold tabular-nums">{m.mrs}</span>}
              <div className="flex w-full max-w-9 flex-col gap-0.5 overflow-hidden rounded-t" style={{ height: `${(m.mrs / max) * 85}%` }}>
                {m.mrs > m.good && <div className="bg-muted-foreground/35" style={{ flexGrow: m.mrs - m.good }} />}
                {m.good > 0 && <div className="bg-chart-1" style={{ flexGrow: m.good }} />}
              </div>
            </div>
          </Tip>
        ))}
      </div>
      <div className="mt-1 flex gap-3 text-center text-[11px] text-muted-foreground">{months.map((m) => <span key={m.month} className="min-w-0 flex-1">{label(m.month)}</span>)}</div>
      <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-chart-1" />Đạt tốt</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-muted-foreground/35" />Còn lại</span>
      </div>
    </div>
  );
}

export function TrendCard({ months }: { months: MemberMonthDto[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Theo thời gian</CardTitle>
        <CardDescription>6 tháng gần nhất, gom theo tháng mở MR</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid items-start gap-6 md:grid-cols-2">
          <section><h3 className="mb-2 text-[13px] font-medium">Số MR</h3><CountBars months={months} /></section>
          <section><h3 className="mb-2 text-[13px] font-medium">Điểm lúc nộp (trung bình tháng)</h3><AreaChart label="Điểm lúc nộp theo tháng" data={months.map((m) => ({ label: label(m.month), value: m.avgScore }))} /></section>
        </div>
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Xem số liệu từng tháng</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] text-[13px] tabular-nums">
              <thead className="text-left text-muted-foreground"><tr>{["Tháng", "MR", "Đạt tốt", "Phải review lại", "Tới khi merge", "Điểm lúc nộp"].map((h) => <th key={h} className="py-1 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month} className="border-t"><td className="py-1">{label(m.month)}</td><td>{m.mrs}</td><td>{m.good}</td><td>{m.reReviewed} ({pct(m.reReviewed, m.mrs)})</td><td>{fmtHours(m.medianHoursToMerge)}</td><td>{fmtScore(m.avgScore)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
