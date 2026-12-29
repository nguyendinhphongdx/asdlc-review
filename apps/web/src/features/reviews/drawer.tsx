import type { InboxItemDto } from "@mrd/contracts";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, XCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { Avatar } from "@/components/ui/avatar";
import { Badge, GradeBadge, SeverityBadge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { fmtDate } from "../../kernel/format.js";
import { ErrorBox, Loading } from "../../kernel/page.js";
import { getRun } from "./api.js";
import { DiscussionTab } from "./discussion.js";
import { ConflictBadge, FlagButton } from "./mr-actions.js";
import { MrStepsBar } from "./mr-steps.js";
import { explain } from "./status-guide.js";

const ORDER = ["blocker", "critical", "major", "minor", "info", "nit"];
const SHOWN = 6;

interface Props {
  item: InboxItemDto | null;
  onClose: () => void;
  onReview: (item: InboxItemDto) => void;
  reviewing: boolean;
  onSeen: (item: InboxItemDto, reviewed: boolean) => void;
  onFlag: (item: InboxItemDto) => void;
  onCloseMr: (item: InboxItemDto) => void;
}

/** Xem nhanh một MR ngay trên danh sách: đang ở đâu, AI thấy gì, làm gì tiếp. */
export function MrDrawer({ item, onClose, onReview, reviewing, onSeen, onFlag, onCloseMr }: Props) {
  return (
    <Sheet open={!!item} onOpenChange={(o) => { if (!o) onClose(); }}>
      {item && (
        <SheetContent>
          <Body item={item} onReview={onReview} reviewing={reviewing} onSeen={onSeen} onFlag={onFlag} onCloseMr={onCloseMr} />
        </SheetContent>
      )}
    </Sheet>
  );
}

function Body({ item: i, onReview, reviewing, onSeen, onFlag, onCloseMr }: Omit<Props, "item" | "onClose"> & { item: InboxItemDto }) {
  const done = i.status === "reviewed" ? i.runId : undefined;
  const q = useQuery({ queryKey: ["run", done], queryFn: () => getRun(done!), enabled: !!done });
  const r = q.data;
  const open = i.bucket !== "merged";
  const findings = (r?.findings ?? []).filter((f) => f.feedback !== "fixed" && f.feedback !== "disagree").sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
  const guide = explain(i.reason);
  return (
    <>
      <header className="border-b px-5 py-4 pr-12">
        <div className="flex items-start gap-2">
          <FlagButton flagged={i.flagged} onToggle={() => onFlag(i)} />
          <SheetTitle className="text-base font-semibold leading-6">!{i.iid} {i.title}</SheetTitle>
        </div>
        <SheetDescription className="mt-1 text-xs text-muted-foreground">{i.repoPath} · <span className="font-mono">{i.sourceBranch} → {i.targetBranch}</span></SheetDescription>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="inline-flex items-center gap-1.5"><Avatar name={i.authorUsername} className="size-[20px] text-[10px]" />{i.authorUsername}</span>
          <span className="text-muted-foreground">cập nhật {fmtDate(i.updatedAt)}</span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <section aria-label="Trạng thái" className="flex flex-col items-start gap-2">
          <div className="flex flex-wrap items-center gap-1.5"><Badge variant={i.status === "failed" ? "danger" : "secondary"}>{i.reason}</Badge>{i.draft && <Badge>Draft</Badge>}{i.conflicts && <ConflictBadge />}</div>
          <MrStepsBar steps={i.steps} />
          {guide && <p className="text-[13px] text-muted-foreground">{guide.meaning} Tiếp theo: {guide.next}.</p>}
          {i.error && <p role="alert" className="text-[13px] text-danger-fg">{i.error}</p>}
        </section>

        {!done && <p className="text-[13px] text-muted-foreground">{i.status === "queued" || i.status === "running" ? "AI đang review, kết quả sẽ hiện ở đây khi xong." : "Commit hiện tại chưa có kết quả review."}</p>}
        {done && q.isLoading && <Loading />}
        {q.error && <ErrorBox error={q.error} />}
        {r && (
          <>
            <section aria-label="Nhận định" className="rounded-lg border bg-card p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2"><h3 className="text-[13px] font-semibold">Nhận định của AI</h3><GradeBadge grade={r.grade} score={r.score} /></div>
              <p className="whitespace-pre-line text-[13.5px] leading-6">{r.summary || "Không có nhận xét."}</p>
            </section>
            <section aria-label="Góp ý chính">
              <h3 className="mb-1.5 text-[13px] font-semibold">Góp ý chưa xử lý ({findings.length})</h3>
              {!findings.length && <p className="text-[13px] text-muted-foreground">Không còn góp ý nào.</p>}
              <ul>
                {findings.slice(0, SHOWN).map((f) => (
                  <li key={f.id} className="border-t py-2 first:border-0">
                    <div className="flex items-start gap-2"><SeverityBadge severity={f.severity} /><span className="min-w-0 text-[13.5px] font-medium">{f.title}</span></div>
                    {f.file && <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{f.file}{f.lineStart ? `:${f.lineStart}` : ""}</div>}
                  </li>
                ))}
              </ul>
              {findings.length > SHOWN && <p className="text-xs text-muted-foreground">Còn {findings.length - SHOWN} góp ý trong trang chi tiết.</p>}
            </section>
          </>
        )}
        <section aria-label="Thảo luận" className="flex flex-col gap-3">
          <h3 className="text-[13px] font-semibold">Thảo luận</h3>
          <DiscussionTab key={`${i.repoId}:${i.iid}`} mr={{ repoId: i.repoId, iid: i.iid }} mrUrl={i.webUrl} reviewedAt={r?.createdAt} />
        </section>
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t px-5 py-3">
        {i.runId
          ? <Link to={`/reviews/${i.runId}`} className={buttonVariants({ size: "sm" })}>Mở chi tiết</Link>
          : <Button size="sm" disabled={reviewing} onClick={() => onReview(i)}>{reviewing ? "Đang xếp hàng…" : "Review"}</Button>}
        {done && open && <Button size="sm" variant="outline" onClick={() => onSeen(i, !i.steps.human)}>{i.steps.human ? "Bỏ đã xem" : "Đã xem"}</Button>}
        <span className="ml-auto flex items-center gap-1">
          {open && <Button size="sm" variant="ghost" className="text-danger-fg" onClick={() => onCloseMr(i)}><XCircle />Đóng MR</Button>}
          <a className={buttonVariants({ size: "sm", variant: "ghost" })} href={i.webUrl} target="_blank" rel="noreferrer"><ExternalLink />GitLab</a>
        </span>
      </footer>
    </>
  );
}
