import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/data-table/data-table";
import { cn } from "@/lib/utils";
import { fmtAgo } from "../../kernel/format.js";
import { useRange } from "../../kernel/range.js";
import { ErrorBox, Loading, PageHeader } from "../../kernel/page.js";
import { getDashboard, getInbox, getLeaders, getOverview, getRepoNames, listFailedRuns } from "./api.js";
import { Insights } from "./insights.js";
import { Leaders } from "./leaders.js";

function Attention({ to, count, label, cta, tone }: { to: string; count: number; label: string; cta: string; tone?: "danger" }) {
  if (count === 0) return null;
  return (
    <Link to={to} className="flex items-center justify-between gap-3 border-t px-6 py-3 text-sm first:border-t-0 hover:bg-muted/50">
      <span className="flex items-center gap-2.5">
        <span className={cn("inline-block size-2 rounded-full", tone === "danger" ? "bg-destructive" : "bg-chart-3")} />
        <span><b className="tabular-nums">{count}</b> {label}</span>
      </span>
      <span className="flex items-center gap-1 text-xs text-muted-foreground">{cta}<ArrowRight className="size-3.5" /></span>
    </Link>
  );
}

export function OverviewPage() {
  const { days } = useRange();
  const q = useQuery({ queryKey: ["overview", days], queryFn: () => getOverview(days) });
  const dash = useQuery({ queryKey: ["dashboard", days], queryFn: () => getDashboard(days) });
  const leaders = useQuery({ queryKey: ["overview-leaders", days], queryFn: () => getLeaders(days) });
  const repos = useQuery({ queryKey: ["overview-repos"], queryFn: getRepoNames });
  const inbox = useQuery({ queryKey: ["overview-inbox"], queryFn: getInbox });
  const failed = useQuery({ queryKey: ["overview-failed"], queryFn: listFailedRuns });
  if (q.isLoading || dash.isLoading) return <Loading />;
  if (q.error || dash.error) return <ErrorBox error={q.error ?? dash.error} />;
  const o = q.data!;

  const since = Date.now() - days * 86_400_000;
  const failedRecent = (failed.data?.items ?? []).filter((r) => new Date(r.createdAt).getTime() >= since).length;
  const awaiting = inbox.data?.items.filter((i) => i.bucket === "you").length ?? 0;
  const critical = (o.findingsBySeverity.blocker ?? 0) + (o.findingsBySeverity.critical ?? 0);
  const waiting = (inbox.data?.items ?? []).filter((i) => i.bucket === "you" || i.bucket === "ai");
  const attentionCount = awaiting + failedRecent + critical + o.secretLeaks;

  return (
    <>
      <PageHeader title="Tổng quan" description={`Chất lượng MR của team trong ${days} ngày qua`}>
        <Link to="/reviews" className={buttonVariants()}><Plus />Review MR</Link>
      </PageHeader>

      <Insights d={dash.data!} o={o} repos={repos.data ?? []} passScore={dash.data!.passScore} leaders={<Leaders rows={leaders.data ?? []} days={days} />} />

      <section className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,420px),1fr))] gap-4">
        <Card className="gap-0 overflow-hidden pb-0">
          <CardHeader className="pb-3"><CardTitle>Cần xử lý</CardTitle></CardHeader>
          <CardContent className="p-0">
            <Attention to="/reviews" count={awaiting} label="MR cần bạn xử lý" cta="Mở hộp MR" />
            <Attention to="/reviews" count={failedRecent} label={`lượt review thất bại trong ${days} ngày`} cta="Xem lịch sử" tone="danger" />
            <Attention to="/reviews" count={critical} label="finding critical / blocker" cta="Xem review" tone="danger" />
            <Attention to="/reviews" count={o.secretLeaks} label="lần lộ secret" cta="Xem review" tone="danger" />
            {attentionCount === 0 && (
              <div className="flex items-center gap-2 px-6 py-8 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-success" />Không có gì cần xử lý.</div>
            )}
          </CardContent>
        </Card>


        <Card className="gap-0 overflow-hidden pb-0">
          <CardHeader className="pb-3"><CardTitle>Việc đang dở{waiting.length > 0 && <span className="ml-2 font-normal text-muted-foreground">({waiting.length})</span>}</CardTitle><CardDescription>MR đang chờ bạn hoặc AI đang xử lý</CardDescription></CardHeader>
          <CardContent className="p-0">
            {waiting.length === 0 ? (
              <div className="flex items-center gap-2 px-6 py-8 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-success" />Không còn việc nào đang dở.</div>
            ) : (
              <ul>
                {waiting.slice(0, 6).map((i) => (
                  <li key={`${i.repoId}-${i.iid}`} className="border-t first:border-0">
                    <Link to="/reviews" className="flex items-center gap-3 px-6 py-2.5 hover:bg-muted/50">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium"><span className="text-muted-foreground">!{i.iid}</span> {i.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{i.repoPath} · {i.authorUsername} · cập nhật {fmtAgo(i.updatedAt)}</span>
                      </span>
                      {i.draft && <Badge variant="secondary">Draft</Badge>}
                      <Badge variant={i.bucket === "ai" ? "info" : i.status === "failed" ? "danger" : "warning"}>{i.reason}</Badge>
                    </Link>
                  </li>
                ))}
                {waiting.length > 6 && <li className="border-t"><Link to="/reviews" className="flex items-center justify-between px-6 py-2.5 text-xs text-muted-foreground hover:bg-muted/50">Xem thêm {waiting.length - 6} MR<ArrowRight className="size-3.5" /></Link></li>}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

        <Card className="overflow-hidden">
          <CardHeader><CardTitle>Quy tắc vi phạm nhiều nhất</CardTitle></CardHeader>
          <DataTable<(typeof o.topRules)[number]>
            aria-label="Quy tắc vi phạm nhiều nhất" compact framed={false} data={o.topRules} getRowId={(r) => r.ruleId} empty="Chưa có dữ liệu" initialSort={[{ id: "count", desc: true }]}
            columns={[
              { accessorKey: "ruleId", header: "Quy tắc", cell: ({ getValue }) => <Badge className="font-mono">{getValue<string>()}</Badge> },
              { accessorKey: "title", header: "Nội dung" },
              { accessorKey: "count", header: "Số lần", meta: { className: "text-right font-medium tabular-nums", headerClassName: "text-right" } },
            ]}
          />
        </Card>
    </>
  );
}
