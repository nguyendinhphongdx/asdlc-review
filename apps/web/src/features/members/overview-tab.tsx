import type { CoachingTrend, MemberProfileDto } from "@mrd/contracts";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtScore } from "../../kernel/format.js";
import { Empty } from "../../kernel/page.js";

const TREND: Record<CoachingTrend, { label: string; tone: string } | null> = {
  better: { label: "đang giảm", tone: "text-success-fg" }, worse: { label: "đang tăng", tone: "text-danger-fg" },
  same: { label: "chưa đổi", tone: "text-muted-foreground" }, unknown: null,
};
const DOT: Record<string, string> = { blocker: "bg-danger", critical: "bg-chart-4", major: "bg-chart-3", minor: "bg-chart-2", info: "bg-muted-foreground" };

/** Điểm lúc nộp của các MR gần nhất, cũ → mới: nhìn là thấy đang lên hay xuống. */
function ScoreBars({ mrs }: { mrs: MemberProfileDto["mrs"] }) {
  const recent = mrs.filter((m) => m.firstScore !== null).slice(0, 16).reverse();
  if (recent.length < 2) return <p className="text-xs text-muted-foreground">Cần ít nhất 2 MR có điểm.</p>;
  return (
    <div className="flex h-24 items-end gap-1" role="img" aria-label={`Điểm lúc nộp: ${recent.map((m) => fmtScore(m.firstScore)).join(", ")}`}>
      {recent.map((m) => <Link key={m.runId} to={`/reviews/${m.runId}`} title={`!${m.iid} · ${fmtScore(m.firstScore)} điểm`} className="min-w-0 max-w-6 flex-1 rounded-t bg-primary/70 hover:bg-primary" style={{ height: `${Math.max(4, m.firstScore!)}%` }} />)}
    </div>
  );
}

export function OverviewTab({ p }: { p: MemberProfileDto }) {
  const stuck = p.mrs.filter((m) => m.state === "opened" && m.openHeavy > 0);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader><CardTitle>Vấn đề hay gặp</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {p.issues.length === 0 && <Empty>Chưa ghi nhận vấn đề nào.</Empty>}
          {p.issues.slice(0, 8).map((i) => (
            <div key={i.key}>
              <div className="flex items-start gap-2 text-sm">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[i.severity] ?? DOT.info)} title={i.severity} />
                <span className="min-w-0 flex-1 font-medium">{i.title}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{i.mrCount}/{p.mrCount} MR{TREND[i.trend] && <span className={TREND[i.trend]!.tone}> · {TREND[i.trend]!.label}</span>}</span>
              </div>
              <div className="ml-4 mt-1.5 h-1 rounded-full bg-secondary"><div className="h-1 rounded-full bg-primary/60" style={{ width: `${Math.round((i.mrCount / Math.max(1, p.mrCount)) * 100)}%` }} /></div>
              <div className="ml-4 mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                {i.examples.map((e) => <Link key={e.runId} to={`/reviews/${e.runId}`} title={e.title} className="hover:text-foreground hover:underline">!{e.iid}{e.file ? ` ${e.file.split("/").pop()}` : ""}</Link>)}
              </div>
            </div>
          ))}
          {p.issues.length > 0 && <p className="text-xs text-muted-foreground">Đếm ở lần nộp đầu của mỗi MR; finding bạn đã đánh dấu không đồng ý không tính.</p>}
        </CardContent>
      </Card>
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader><CardTitle>Đang vướng</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {stuck.length === 0 && <p className="text-muted-foreground">Không có MR nào đang mở còn vấn đề nặng.</p>}
            {stuck.map((m) => (
              <Link key={m.runId} to={`/reviews/${m.runId}`} className="group flex items-start justify-between gap-3">
                <span className="min-w-0"><span className="block truncate font-medium group-hover:underline">!{m.iid} {m.title}</span><span className="block truncate text-xs text-muted-foreground">{m.repoName}</span></span>
                <Badge variant="danger">{m.openHeavy}</Badge>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Điểm lúc nộp</CardTitle></CardHeader>
          <CardContent><ScoreBars mrs={p.mrs} /></CardContent>
        </Card>
      </div>
    </div>
  );
}
