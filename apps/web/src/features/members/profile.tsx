import type { MemberMrDto } from "@mrd/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable, type ColumnDef } from "@/components/data-table/data-table";
import { fmtDate, fmtScore } from "../../kernel/format.js";
import { ErrorBox, Loading } from "../../kernel/page.js";
import { createPlan, deletePlan, getProfile } from "./api.js";
import { OverviewTab } from "./overview-tab.js";
import { PlanCard } from "./plan-card.js";

type Tab = "overview" | "mrs" | "plan";

/** Hồ sơ một thành viên: đang vướng gì, hay lặp lỗi gì, và kế hoạch cải thiện theo thời gian. */
export function MemberProfilePage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const key = ["member-profile", id];
  const q = useQuery({ queryKey: key, queryFn: () => getProfile(id) });
  const [sp, setSp] = useSearchParams();
  const tab: Tab = sp.get("tab") === "mrs" ? "mrs" : sp.get("tab") === "plan" ? "plan" : "overview";
  const make = useMutation({ mutationFn: () => createPlan(id), onSuccess: (d) => qc.setQueryData(key, d) });
  const del = useMutation({ mutationFn: deletePlan, onSuccess: () => qc.invalidateQueries({ queryKey: key }) });
  if (q.isLoading) return <Loading />;
  const p = q.data;
  if (!p) return <ErrorBox error={q.error} />;
  const columns: ColumnDef<MemberMrDto>[] = [
    { id: "mr", header: "Merge request", accessorFn: (m) => `!${m.iid} ${m.title}`, meta: { className: "max-w-[360px]" }, cell: ({ row: { original: m } }) => <><Link to={`/reviews/${m.runId}`} className="block truncate font-medium hover:underline">!{m.iid} {m.title}</Link><span className="block truncate text-xs text-muted-foreground">{m.repoName}</span></> },
    { accessorKey: "reviewedAt", header: "Review lúc", meta: { className: "text-xs whitespace-nowrap text-muted-foreground" }, cell: ({ getValue }) => fmtDate(getValue<string>()) },
    { id: "score", header: "Điểm đầu → cuối", accessorFn: (m) => m.firstScore ?? undefined, meta: { className: "tabular-nums whitespace-nowrap" }, cell: ({ row: { original: m } }) => (m.rounds > 1 ? `${fmtScore(m.firstScore)} → ${fmtScore(m.latestScore)}` : fmtScore(m.firstScore)) },
    { accessorKey: "rounds", header: "Vòng", meta: { className: "tabular-nums" } },
    { accessorKey: "issues", header: "Vấn đề lúc nộp", meta: { className: "tabular-nums" } },
    { id: "state", header: "MR", accessorFn: (m) => (m.state === "merged" ? "Đã merge" : m.state === "closed" ? "Đã đóng" : "Đang mở"),
      cell: ({ row: { original: m }, getValue }) => (m.state === "merged" && m.openHeavy > 0 ? <Badge variant="danger">Merge khi còn {m.openHeavy} vấn đề nặng</Badge> : <Badge variant="secondary">{getValue<string>()}</Badge>) },
  ];
  const tabs: { id: Tab; label: string }[] = [{ id: "overview", label: "Tổng quan" }, { id: "mrs", label: `Merge request (${p.mrCount})` }, { id: "plan", label: `Kế hoạch cải thiện${p.plans.length ? ` (${p.plans.length})` : ""}` }];
  return (
    <>
      <Link to="/members" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />Thành viên</Link>
      <Card><CardContent className="flex flex-wrap items-center gap-x-8 gap-y-4 p-5">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Avatar name={p.member.name} src={p.member.avatarUrl} className="size-16 text-lg" />
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold leading-tight">{p.member.name}</h1>
            <p className="truncate text-[13px] text-muted-foreground">{[p.member.role, p.member.team, ...p.member.accounts.map((a) => `@${a.split(":").pop()}`)].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
        <dl className="flex gap-8 text-[13px]">
          <div><dt className="text-muted-foreground">MR đã review</dt><dd className="text-lg font-semibold tabular-nums">{p.mrCount}</dd></div>
          <div><dt className="text-muted-foreground">Điểm lúc nộp</dt><dd className="text-lg font-semibold tabular-nums">{fmtScore(p.avgFirstScore)}{p.scoreChange != null && p.scoreChange !== 0 && <span className={cn("ml-1.5 text-xs", p.scoreChange > 0 ? "text-success-fg" : "text-danger-fg")} title="Nửa gần đây so với nửa trước">{p.scoreChange > 0 ? "▲" : "▼"} {Math.abs(p.scoreChange)}</span>}</dd></div>
        </dl>
      </CardContent></Card>
      <div role="tablist" aria-label="Hồ sơ thành viên" className="flex gap-1 border-b">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setSp(t.id === "overview" ? {} : { tab: t.id }, { replace: true })}
            className={cn("-mb-px h-9 border-b-2 px-3.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</button>
        ))}
      </div>
      {tab === "overview" && (
        <>
          {make.error && <ErrorBox error={make.error} />}
          <OverviewTab p={p} assessing={make.isPending} onAssess={() => make.mutate()} />
        </>
      )}
      {tab === "mrs" && <DataTable<MemberMrDto> aria-label="Lịch sử MR" columns={columns} data={p.mrs} getRowId={(m) => m.runId} unit="MR" minWidth={760} search={{ placeholder: "Tìm MR…" }} initialSort={[{ id: "reviewedAt", desc: true }]} empty="Chưa có MR nào được review" />}
      {tab === "plan" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-[13px] text-muted-foreground">AI đọc lịch sử review và đề xuất tối đa 3 trọng tâm. Để hỗ trợ phát triển, không phải đánh giá nhân sự. Mỗi lần lập tốn một lượt gọi AI.</p>
            <Button disabled={make.isPending || !p.mrCount} onClick={() => make.mutate()}>{make.isPending ? "AI đang soạn…" : p.plans.length ? "Lập kế hoạch mới" : "Nhờ AI lập kế hoạch"}</Button>
          </div>
          {(make.error || del.error) && <ErrorBox error={make.error ?? del.error} />}
          {p.plans.map((plan) => <PlanCard key={plan.id} plan={plan} onDelete={() => { if (confirm("Xoá kế hoạch này?")) del.mutate(plan.id); }} />)}
        </>
      )}
    </>
  );
}
