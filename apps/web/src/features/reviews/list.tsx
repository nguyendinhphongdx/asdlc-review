import type { InboxBucket, InboxItemDto, RunListItemDto } from "@mrd/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Eye, ExternalLink, FileSearch, Loader2, RefreshCw, RotateCw, Star, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { LANE_LABEL, LaneBadge } from "./routing";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { Badge, GradeBadge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { DataTable, type ColumnDef } from "@/components/data-table/data-table";
import { fmtDate, fmtDur } from "../../kernel/format.js";
import { ErrorBox, PageHeader } from "../../kernel/page.js";
import { getInbox, listRuns, openRunStream, refreshInbox, setReviewed } from "./api.js";
import { MrStepsBar } from "./mr-steps.js";
import { explain, GUIDE, StatusGuide } from "./status-guide.js";
import { Tip } from "@/kernel/tip";
import { useReviewRequest } from "./use-review-request.js";
import { MrDrawer } from "./drawer.js";
import { CloseMrDialog, ConflictBadge, FlagButton, useFlagMr } from "./mr-actions.js";
import { FindMrDialog } from "./find-dialog.js";
import { stageLabel } from "../../kernel/stages.js";

const SEV_DOT: [string, string][] = [["blocker", "bg-danger"], ["critical", "bg-chart-4"], ["major", "bg-chart-3"], ["minor", "bg-chart-2"]];

function Status({ status, stage, error }: { status: string; stage: string | null; error: string | null }) {
  if (status === "succeeded") return <Badge variant="success">Hoàn tất</Badge>;
  if (status === "failed") return <Badge variant="danger" title={error ?? ""}>Lỗi{stage ? ` · ${stageLabel(stage)}` : ""}</Badge>;
  if (status === "running") return <Badge variant="info"><span className="size-1.5 animate-pulse rounded-full bg-primary" />Đang review{stage && stage !== "start" ? ` · ${stageLabel(stage)}` : ""}</Badge>;
  if (status === "queued") return <Badge variant="warning"><span className="size-1.5 animate-pulse rounded-full bg-current" />Đang chờ · hàng đợi</Badge>;
  if (status === "skipped") return <Badge title={error ?? ""}>Bỏ qua</Badge>;
  if (status === "cancelled") return <Badge title={error ?? ""}>Đã dừng</Badge>;
  return <Badge>{status === "queued" ? "Đang chờ" : status}</Badge>;
}

const TABS = [{ id: "inbox", label: "Merge request" }, { id: "history", label: "Đã review & lịch sử" }] as const;

function useLiveRuns() {
  const qc = useQueryClient();
  // Cập nhật ngay khi có tiến trình mới (SSE); polling chỉ là dự phòng.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    // invalidate → TanStack Query tự refetch; gộp các sự kiện dồn dập trong 150ms.
    const refresh = () => { clearTimeout(t); t = setTimeout(() => { void qc.invalidateQueries({ queryKey: ["runs"] }); void qc.invalidateQueries({ queryKey: ["inbox"] }); }, 150); };
    const close = openRunStream({ onRunStatus: refresh, onDone: refresh });
    return () => { clearTimeout(t); close(); };
  }, [qc]);
}

type ViewId = InboxBucket | "watch" | "all";
/** `optional`: chỉ hiện khi có MR, để hàng lọc không đầy những mục trống. */
const VIEWS: { id: ViewId; label: string; badge: "warning" | "info" | "secondary" | "success"; optional?: boolean }[] = [
  { id: "you", label: "Chờ bạn", badge: "warning" },
  { id: "watch", label: "Đáng chú ý", badge: "warning", optional: true },
  { id: "ai", label: "AI đang làm", badge: "info" },
  { id: "seen", label: "Đã xem", badge: "secondary" },
  { id: "commented", label: "Đã comment", badge: "success" },
  { id: "merged", label: "Đã merge", badge: "secondary" },
  { id: "later", label: "Chưa cần", badge: "secondary", optional: true },
  { id: "all", label: "Tất cả", badge: "secondary" },
];
const EMPTY: Record<ViewId, string> = {
  watch: "Không có MR nào được đánh dấu, xung đột hay có lỗi nặng.",
  you: "Không có MR nào đang chờ bạn.", ai: "AI không có việc đang làm.", seen: "Không có MR nào đã xem mà chưa comment.",
  commented: "Không có MR nào đã comment đang mở.", merged: "Không có MR nào merge trong 14 ngày qua.", later: "Không có MR nào bị bỏ qua.",
  all: "Không có MR nào. Bấm “Làm mới” để poll ngay, hoặc “Tìm MR” để chọn MR từ repo chưa thêm.",
};
/** Đáng chú ý: bạn đánh dấu, hoặc MR đang mở bị xung đột / còn lỗi blocker, critical. */
const noteworthy = (i: InboxItemDto) => i.flagged || (i.bucket !== "merged" && (i.conflicts || i.severe > 0 || i.authorReplies > 0));
const itemKey = (i: InboxItemDto) => `${i.repoId}-${i.iid}`;
const ago = (iso: string | null) => (iso ? fmtDate(iso) : "chưa lần nào");
const RUN_STATUS = { succeeded: "Hoàn tất", failed: "Lỗi", running: "Đang review", queued: "Đang chờ", skipped: "Bỏ qua" } as const;

function InboxTab() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [closing, setClosing] = useState<InboxItemDto | null>(null);
  const flag = useFlagMr();
  const q = useQuery({ queryKey: ["inbox"], queryFn: getInbox, refetchInterval: 30000 });
  const refresh = useMutation({ mutationFn: refreshInbox, onSuccess: (d) => qc.setQueryData(["inbox"], d) });
  const req = useReviewRequest();
  const confirmSeen = useMutation({ mutationFn: (a: { runId: string; reviewed: boolean }) => setReviewed(a.runId, a.reviewed), onSuccess: () => qc.invalidateQueries({ queryKey: ["inbox"] }) });
  const run = { ...req, mutate: (url: string) => req.mutate({ url }), variables: req.variables && "url" in req.variables ? req.variables.url : undefined };
  const d = q.data;
  const [view, setView] = useState<ViewId>("you");
  const all = d?.items ?? [];
  const inView = (v: ViewId) => (i: InboxItemDto) => v === "all" || (v === "watch" ? noteworthy(i) : i.bucket === v);
  const toggleFlag = (i: InboxItemDto) => flag.mutate({ repoId: i.repoId, iid: i.iid, flagged: !i.flagged });
  // Lấy lại từ dữ liệu mới nhất để ngăn xem nhanh tự cập nhật theo danh sách.
  const opened = all.find((i) => itemKey(i) === openKey) ?? null;
  const shown = all.filter(inView(view));
  const badge = (i: InboxItemDto) => (i.status === "failed" || (i.bucket === "merged" && !i.steps.ai) ? "danger" : VIEWS.find((v) => v.id === i.bucket)!.badge);
  /** Đang chờ xác nhận: AI xong ở commit này, bạn chưa bấm đã xem. */
  const canConfirm = (i: InboxItemDto) => !!i.runId && i.steps.ai && !i.steps.human;
  const columns: ColumnDef<InboxItemDto>[] = [
    { id: "mr", header: "Merge request", accessorFn: (i) => `!${i.iid} ${i.title}`, meta: { className: "max-w-[360px]" },
      cell: ({ row: { original: i } }) => (<div className="flex items-start gap-1">
        <FlagButton flagged={i.flagged} pending={flag.isPending} onToggle={() => toggleFlag(i)} />
        <div className="min-w-0">
          <button type="button" onClick={() => setOpenKey(itemKey(i))} className="block w-full truncate text-left font-medium outline-none hover:underline focus-visible:underline">!{i.iid} {i.title}</button>
          <span className="block truncate font-mono text-xs text-muted-foreground">{i.sourceBranch} → {i.targetBranch}</span>
        </div>
      </div>) },
    { id: "repo", header: "Repo", accessorFn: (i) => i.repoPath.split("/").pop() ?? i.repoPath, meta: { className: "max-w-[200px] truncate" }, cell: ({ row: { original: i }, getValue }) => <span title={i.repoPath}>{getValue<string>()}</span> },
    { accessorKey: "authorUsername", header: "Tác giả", cell: ({ getValue }) => <span className="inline-flex items-center gap-2"><Avatar name={getValue<string>()} />{getValue<string>()}</span> },
    { accessorKey: "updatedAt", header: "Cập nhật", meta: { className: "text-xs text-muted-foreground whitespace-nowrap" }, cell: ({ getValue }) => fmtDate(getValue<string>()) },
    { id: "lane", header: "Luồng", accessorFn: (i) => (i.routing ? LANE_LABEL[i.routing.lane] : "Chưa rõ"), cell: ({ row: { original: i } }) => (i.routing ? <LaneBadge routing={i.routing} /> : <span className="text-muted-foreground">—</span>) },
    { id: "status", header: "Trạng thái", accessorFn: (i) => i.reason,
      cell: ({ row: { original: i } }) => (<div className="flex flex-col items-start gap-1.5">
        <span><Tip text={i.error ?? (explain(i.reason) ? `${explain(i.reason)!.meaning} Tiếp theo: ${explain(i.reason)!.next}.` : i.reason)}><span tabIndex={0} className="inline-flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"><Badge variant={badge(i)}>{i.status === "running" && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}{i.reason}{i.status === "running" && i.stage && i.stage !== "start" ? ` · ${stageLabel(i.stage)}` : ""}</Badge></span></Tip>{i.draft && <Badge className="ml-1.5">Draft</Badge>}{i.conflicts && <span className="ml-1.5"><ConflictBadge /></span>}{i.severe > 0 && i.bucket !== "merged" && <Badge variant="danger" className="ml-1.5">{i.severe} lỗi nặng</Badge>}{i.authorReplies > 0 && <Badge variant="warning" className="ml-1.5" title="Tác giả đã viết sau lần review gần nhất, chưa ai trả lời">{i.authorReplies} phản hồi mới</Badge>}</span>
        <MrStepsBar steps={i.steps} />
      </div>) },
    { id: "review", header: () => <span className="sr-only">Thao tác nhanh</span>, enableSorting: false, enableHiding: false, meta: { className: "w-32 text-right", headerClassName: "w-32" },
      // Mỗi dòng một nút chính; việc còn lại nằm trong menu ⋯.
      cell: ({ row: { original: i } }) => i.status === "failed" && i.runId ? <Button size="sm" variant="outline" disabled={run.isPending} onClick={() => run.mutate(i.webUrl)}>Review lại</Button>
        : i.runId && (i.status === "reviewed" || i.status === "queued" || i.status === "running") ? <Link to={`/reviews/${i.runId}`} className={buttonVariants({ size: "sm", variant: i.bucket === "you" ? "default" : "outline" })}>{i.status === "reviewed" ? "Xem kết quả" : "Tiến trình"}</Link>
        : <Button size="sm" variant={i.bucket === "you" ? "default" : "outline"} disabled={run.isPending} onClick={() => run.mutate(i.webUrl)}>{run.isPending && run.variables === i.webUrl ? "Đang xếp…" : "Review"}</Button> },
  ];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Lọc theo việc cần làm" className="flex flex-wrap gap-1 rounded-lg bg-secondary p-1">
          {VIEWS.filter((v) => !v.optional || view === v.id || all.some(inView(v.id))).map((v) => (
            <Tip key={v.id} side="bottom" text={GUIDE.find((g) => g.bucket === v.id)?.hint ?? (v.id === "watch" ? "MR bạn đánh dấu, đang xung đột hoặc còn lỗi blocker/critical" : "Mọi MR đang theo dõi")}><button type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}
              className={cn("h-8 rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", view === v.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {v.label}<span className="ml-1.5 tabular-nums text-muted-foreground">{all.filter(inView(v.id)).length}</span>
            </button></Tip>
          ))}
        </div>
        <div className="flex items-center gap-2.5">
          <StatusGuide />
          <p className="text-xs text-muted-foreground" aria-live="polite" title={d ? `Đã quét ${d.repos.polled}/${d.repos.enabled} repo, thấy ${d.openMrs} MR đang mở. ${d.autoPolling ? "Tự động poll và tự xếp hàng review cho repo bật tự động." : "Chế độ thủ công/webhook: chỉ cập nhật danh sách."}` : undefined}>{d ? `Cập nhật ${ago(d.polledAt)}` : "Đang tải…"}</p>
          <Button size="sm" variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate()}><RefreshCw className={cn(refresh.isPending && "animate-spin")} />{refresh.isPending ? "Đang poll…" : "Làm mới"}</Button>
        </div>
      </div>
      {d && !d.connected && (
        <section role="alert" className="rounded-xl border border-danger bg-danger-bg px-5 py-4 text-danger-fg">
          <div className="font-semibold">Chưa kết nối GitLab nên poller không lấy được MR nào</div>
          <div className="mt-0.5 text-[13px]">Vào <Link className="font-medium underline" to="/settings">Cài đặt → Kết nối</Link> để nhập URL và token (nếu đã nhập mà vẫn báo thế này, token có thể không giải mã được: hãy nhập lại).</div>
        </section>
      )}
      {d?.connected && d.repos.enabled === 0 && (
        <section role="status" className="rounded-xl border border-warning bg-warning-bg px-5 py-4 text-warning-fg">
          <div className="font-semibold">Chưa có repo nào được thêm</div>
          <div className="mt-0.5 text-[13px]">Poller chỉ quét các repo đã thêm. Thêm ở trang <Link className="font-medium underline" to="/repos">Repository</Link>, hoặc bấm “Tìm MR” và review một MR (repo sẽ tự được thêm).</div>
        </section>
      )}
      {refresh.error && <ErrorBox error={refresh.error} />}
      {run.error && <ErrorBox error={run.error} />}
      {confirmSeen.error && <ErrorBox error={confirmSeen.error} />}
      {flag.error && <ErrorBox error={flag.error} />}
      {run.notice && !run.error && <p role="status" className="text-[13px] text-muted-foreground">{run.notice}</p>}
      {d?.errors.map((e) => <p key={e.repo} role="alert" className="text-[13px] text-danger-fg">Không lấy được MR của {e.repo}: {e.message}</p>)}
      <DataTable<InboxItemDto>
        aria-label="Danh sách MR" columns={columns} data={shown} loading={q.isLoading} error={q.error}
        getRowId={(i) => `${i.repoId}-${i.iid}`} unit="MR" minWidth={860}
        search={{ placeholder: "Tìm theo tiêu đề, repo, tác giả…" }}
        filters={[{ columnId: "repo", label: "Repo" }, { columnId: "authorUsername", label: "Tác giả" }, { columnId: "status", label: "Trạng thái" }]}
        initialSort={[{ id: "updatedAt", desc: true }]}
        onRowClick={(i) => setOpenKey(itemKey(i))}
        rowActions={(i) => [
          { label: "Xem nhanh", icon: <Eye />, onSelect: () => setOpenKey(itemKey(i)) },
          { label: "Mở chi tiết", icon: <FileSearch />, onSelect: () => nav(`/reviews/${i.runId}`), hidden: () => !i.runId },
          { label: i.runId ? "Review lại" : "Review ngay", icon: <RotateCw />, onSelect: () => run.mutate(i.webUrl), hidden: () => i.bucket === "merged" || i.status === "queued" || i.status === "running" },
          { label: i.flagged ? "Bỏ đánh dấu" : "Đánh dấu quan trọng", icon: <Star />, separator: true, onSelect: () => toggleFlag(i) },
          { label: "Xác nhận đã xem", icon: <Check />, onSelect: () => confirmSeen.mutate({ runId: i.runId!, reviewed: true }), hidden: () => !canConfirm(i) },
          { label: "Bỏ xác nhận đã xem", icon: <Check />, onSelect: () => confirmSeen.mutate({ runId: i.runId!, reviewed: false }), hidden: () => !i.runId || !i.steps.human },
          { label: "Mở trên GitLab", icon: <ExternalLink />, separator: true, onSelect: () => window.open(i.webUrl, "_blank", "noopener") },
          { label: "Sao chép link MR", icon: <Copy />, onSelect: () => void navigator.clipboard?.writeText(i.webUrl) },
          { label: "Đóng MR", icon: <XCircle />, separator: true, destructive: true, onSelect: () => setClosing(i), hidden: () => i.bucket === "merged" },
        ]}
        empty={EMPTY[view]}
      />
      <MrDrawer item={opened} onClose={() => setOpenKey(null)} onReview={(i) => run.mutate(i.webUrl)} reviewing={run.isPending}
        onSeen={(i, reviewed) => confirmSeen.mutate({ runId: i.runId!, reviewed })} onFlag={toggleFlag} onCloseMr={setClosing} />
      <CloseMrDialog target={closing} onClose={() => setClosing(null)} onDone={() => setOpenKey(null)} />
    </>
  );
}

function HistoryTab() {
  const nav = useNavigate();
  const re = useReviewRequest({ open: true });
  const q = useQuery({ queryKey: ["runs"], queryFn: () => listRuns({ limit: 100 }), refetchInterval: 20000 });
  const total = (r: RunListItemDto) => Object.values(r.findingCounts).reduce((a, b) => a + b, 0);
  const columns: ColumnDef<RunListItemDto>[] = [
    { id: "mr", header: "Merge request", accessorFn: (r) => `!${r.mr.iid} ${r.mr.title}`, meta: { className: "min-w-[280px]" }, cell: ({ row: { original: r } }) => <Link to={`/reviews/${r.id}`} className="font-medium hover:underline">!{r.mr.iid} {r.mr.title}</Link> },
    { id: "author", header: "Tác giả", accessorFn: (r) => r.mr.authorUsername, cell: ({ getValue }) => <span className="inline-flex items-center gap-2"><Avatar name={getValue<string>()} />{getValue<string>()}</span> },
    { accessorKey: "round", header: "Vòng", meta: { className: "tabular-nums" } },
    { id: "score", header: "Điểm", accessorFn: (r) => (r.status === "succeeded" ? r.score ?? undefined : undefined), sortUndefined: "last",
      cell: ({ row: { original: r } }) => (r.status === "succeeded" ? <GradeBadge grade={r.grade} score={r.score} /> : <Badge>—</Badge>) },
    { id: "findings", header: "Finding", accessorFn: total, cell: ({ row: { original: r } }) => <span className="inline-flex gap-2.5 text-xs">{SEV_DOT.map(([k, c]) => (r.findingCounts[k] ? <span key={k} className="inline-flex items-center gap-1"><span className={`size-2 rounded-full ${c}`} />{r.findingCounts[k]}</span> : null))}</span> },
    { id: "changes", header: "Thay đổi", accessorFn: (r) => r.additions + r.deletions, meta: { className: "font-mono text-xs whitespace-nowrap" },
      cell: ({ row: { original: r } }) => <><span className="text-success-fg">+{r.additions}</span> <span className="text-danger-fg">−{r.deletions}</span> · {r.filesChanged} file</> },
    { accessorKey: "durationMs", header: "Thời gian", meta: { className: "tabular-nums" }, cell: ({ getValue }) => fmtDur(getValue<number | null>()) },
    { accessorKey: "status", header: "Trạng thái", meta: { filterLabels: RUN_STATUS }, cell: ({ row: { original: r } }) => <Status status={r.status} stage={r.stage} error={r.error} /> },
    { accessorKey: "createdAt", header: "Lúc", meta: { className: "text-xs text-muted-foreground whitespace-nowrap" }, cell: ({ getValue }) => fmtDate(getValue<string>()) },
  ];
  return (
    <>
      {re.error && <ErrorBox error={re.error} />}
      {re.isPending && <p role="status" className="text-[13px] text-muted-foreground">Đang xếp hàng review…</p>}
      <DataTable<RunListItemDto>
        aria-label="Lịch sử review" columns={columns} data={q.data?.items ?? []} loading={q.isLoading} error={q.error} getRowId={(r) => r.id}
        unit="lần review" minWidth={980} search={{ placeholder: "Tìm theo tiêu đề, tác giả…" }}
        filters={[{ columnId: "author", label: "Tác giả" }, { columnId: "status", label: "Trạng thái" }]}
        initialSort={[{ id: "createdAt", desc: true }]} empty="Chưa có lần review nào"
        rowActions={(r) => [
          { label: "Xem chi tiết", onSelect: () => nav(`/reviews/${r.id}`) },
          { label: "Review lại", onSelect: () => re.mutate({ mrId: r.mr.id }) },
          { label: "Mở MR trên GitLab", onSelect: () => window.open(r.mr.webUrl, "_blank", "noopener") },
        ]}
      />
    </>
  );
}

export function ReviewsPage() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") === "history" ? "history" : "inbox";
  useLiveRuns();
  const go = (id: string) => setSp(id === "inbox" ? {} : { tab: id }, { replace: true });
  return (
    <>
      <PageHeader title="Review">
        <FindMrDialog />
      </PageHeader>
      <div role="tablist" aria-label="Danh sách review" className="-mt-2 flex gap-1 border-b">
        {TABS.map((t) => (
          <button key={t.id} id={`tab-${t.id}`} role="tab" type="button" aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} tabIndex={tab === t.id ? 0 : -1} onClick={() => go(t.id)}
            onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { const n = TABS[(TABS.findIndex((x) => x.id === tab) + 1) % TABS.length]!; go(n.id); document.getElementById(`tab-${n.id}`)?.focus(); } }}
            className={cn("-mb-px h-9 border-b-2 px-3.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="flex flex-col gap-4">
        {tab === "inbox" ? <InboxTab /> : <HistoryTab />}
      </div>
    </>
  );
}
