import type { CoachingTrend, MemberPlanDto, MemberProfileDto } from "@mrd/contracts";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtDate, fmtScore } from "../../kernel/format.js";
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

/** Chữ AI viết hay bọc tên hàm trong dấu `: hiện thành chữ mã thay vì dấu thô. */
const rich = (text: string) => text.split("`").map((part, n) => (n % 2 ? <code key={n} className="font-mono text-[0.95em]">{part}</code> : part));

/** Một vấn đề: chuyện gì, AI nhận xét gì, và từng lần mắc kèm code. */
function Issue({ issue: i, total, insight }: { issue: MemberProfileDto["issues"][number]; total: number; insight: MemberPlanDto["insights"][number] | undefined }) {
  const latest = i.examples[0];
  return (
    <div className="border-t pt-4 first:border-0 first:pt-0">
      <div className="flex items-start gap-2 text-sm">
        <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[i.severity] ?? DOT.info)} title={i.severity} />
        <span className="min-w-0 flex-1 font-medium">{i.title}</span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{i.mrCount}/{total} MR{TREND[i.trend] && <span className={TREND[i.trend]!.tone}> · {TREND[i.trend]!.label}</span>}</span>
      </div>
      <div className="ml-4 flex flex-col gap-2 text-[13px]">
        {latest?.why && <p className="mt-1 text-muted-foreground">{rich(latest.why)}</p>}
        {insight && (
          <div className="rounded-lg bg-secondary px-3 py-2">
            <p><span className="font-medium">AI nhận xét: </span>{rich(insight.assessment)}</p>
            <p className="mt-1"><span className="font-medium">Nên làm: </span>{rich(insight.advice)}</p>
          </div>
        )}
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Xem {i.examples.length} lần gặp gần nhất</summary>
          <div className="mt-2 flex flex-col gap-3">
            {i.examples.map((e) => (
              <div key={e.runId} className="flex min-w-0 flex-col gap-1.5">
                <Link to={`/reviews/${e.runId}`} className="font-medium hover:underline">!{e.iid} {e.title}</Link>
                <p>{e.finding}{e.file && <span className="ml-1.5 font-mono text-xs text-muted-foreground">{e.file}</span>}</p>
                {e.evidence && <pre className="max-h-40 overflow-auto rounded-md border bg-background p-2.5 font-mono text-xs">{e.evidence}</pre>}
                {e.suggestion && <p className="text-muted-foreground">Cách sửa: {rich(e.suggestion)}</p>}
              </div>
            ))}
          </div>
        </details>
      </div>
    </div>
  );
}

export function OverviewTab({ p, assessing, onAssess }: { p: MemberProfileDto; assessing: boolean; onAssess: () => void }) {
  const latest = p.plans[0];
  const stuck = p.mrs.filter((m) => m.state === "opened" && m.openHeavy > 0);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>Vấn đề hay gặp</CardTitle>
            <CardDescription>{latest?.insights.length ? `AI nhận xét ngày ${fmtDate(latest.createdAt)}, dựa trên ${latest.basedOnMrs} MR` : "AI có thể đọc các lần mắc lỗi và chỉ ra thói quen đằng sau (một lượt gọi AI, kèm kế hoạch cải thiện)"}</CardDescription>
          </div>
          {p.issues.length > 0 && <Button size="sm" variant={latest?.insights.length ? "outline" : "default"} disabled={assessing} onClick={onAssess}>{assessing ? "AI đang đọc…" : latest?.insights.length ? "Đánh giá lại" : "Nhờ AI đánh giá"}</Button>}
        </CardHeader>
        {latest?.insights.length ? <p className="px-5 pb-3 text-sm">{latest.summary}</p> : null}
        <CardContent className="flex flex-col gap-4">
          {p.issues.length === 0 && <Empty>Chưa ghi nhận vấn đề nào.</Empty>}
          {p.issues.slice(0, 8).map((i) => <Issue key={i.key} issue={i} total={p.mrCount} insight={latest?.insights.find((x) => x.key === i.key)} />)}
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
