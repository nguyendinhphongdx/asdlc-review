import type { MrDiscussionDto, MrNoteDto } from "@mrd/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, GitCommitHorizontal, RefreshCw, Reply, Send } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fmtDate } from "../../kernel/format.js";
import { ErrorBox, Loading } from "../../kernel/page.js";
import { getDiscussion, sendReply } from "./api.js";

type Commit = MrDiscussionDto["commits"][number];
type Event = { at: string; thread: MrNoteDto[] } | { at: string; commits: Commit[] };

export interface MrKey { repoId: string; iid: number }
export const useDiscussion = (mr: MrKey | undefined) => useQuery({ queryKey: ["discussion", mr?.repoId, mr?.iid], queryFn: () => getDiscussion(mr!.repoId, mr!.iid), enabled: !!mr, staleTime: 30_000, refetchInterval: 60_000 });

/** Ô viết comment. Gửi là đăng thẳng lên MR nên chỉ gửi khi bấm nút hoặc ⌘/Ctrl+Enter. */
function Composer({ mr, threadId, autoFocus, onDone }: { mr: MrKey; threadId?: string; autoFocus?: boolean; onDone?: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: () => sendReply(mr.repoId, mr.iid, text.trim(), threadId),
    onSuccess: () => { setText(""); onDone?.(); for (const k of ["discussion", "inbox", "comment-posts"]) void qc.invalidateQueries({ queryKey: [k] }); },
  });
  const submit = () => { if (text.trim() && !send.isPending) send.mutate(); };
  return (
    <div className="flex flex-col gap-2">
      <Textarea aria-label={threadId ? "Trả lời trong luồng" : "Viết comment mới"} placeholder={threadId ? "Trả lời…" : "Viết comment lên MR…"} rows={threadId ? 2 : 3} autoFocus={autoFocus} value={text} disabled={send.isPending}
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }} />
      {send.error && <ErrorBox error={send.error} />}
      <div className="flex justify-end gap-2">
        {onDone && <Button variant="ghost" size="sm" disabled={send.isPending} onClick={onDone}>Huỷ</Button>}
        <Button size="sm" disabled={!text.trim() || send.isPending} onClick={submit}><Send />{send.isPending ? "Đang gửi…" : "Gửi lên MR"}</Button>
      </div>
    </div>
  );
}

/** Gộp luồng comment và commit theo thời gian; các commit liền nhau thu thành một mốc. */
function timeline(d: MrDiscussionDto, since: string): Event[] {
  const threads = new Map<string, MrNoteDto[]>();
  for (const n of d.notes) threads.set(n.threadId, [...(threads.get(n.threadId) ?? []), n]);
  const all: Event[] = [...[...threads.values()].map((thread) => ({ at: thread.at(-1)!.createdAt, thread })), ...d.commits.map((c) => ({ at: c.createdAt, commits: [c] }))].sort((a, b) => a.at.localeCompare(b.at));
  return all.reduce<Event[]>((out, e) => {
    const last = out.at(-1);
    if (last && "commits" in last && "commits" in e && (last.at > since) === (e.at > since)) out[out.length - 1] = { at: e.at, commits: [...last.commits, ...e.commits] };
    else out.push(e);
    return out;
  }, []);
}

function Note({ n, fresh }: { n: MrNoteDto; fresh: boolean }) {
  // Comment của app thường dài và đã có ở tab Góp ý: thu gọn sẵn.
  const long = n.fromApp || n.body.length > 600;
  const [open, setOpen] = useState(!long);
  // Comment của app là markdown dựng sẵn: bỏ ký hiệu cho dễ đọc. Comment của người giữ nguyên (có thể chứa code).
  const text = n.fromApp ? n.body.replace(/<\/?(sub|details|summary|br)\b[^>]*>|\*\*|^#+\s*/gm, "").replace(/\n{3,}/g, "\n\n").trim() : n.body;
  return (
    <div className="flex gap-2.5">
      <Avatar name={n.fromApp ? "AI" : n.author} className="size-[24px] flex-none text-[10px]" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{n.fromApp ? "ASDLC Review" : n.author}</span>
          {n.fromAuthor && !n.fromApp && <Badge variant="info">Tác giả</Badge>}
          <span>{fmtDate(n.createdAt)}</span>
          {fresh && !n.fromApp && <Badge variant="warning">Mới</Badge>}
        </div>
        <p className={`mt-0.5 whitespace-pre-wrap break-words text-[13px] ${open ? "" : "line-clamp-3"} ${n.fromApp ? "text-muted-foreground" : ""}`}>{text}</p>
        {long && <button type="button" onClick={() => setOpen(!open)} className="text-xs font-medium text-primary hover:underline">{open ? "Thu gọn" : "Xem hết"}</button>}
      </div>
    </div>
  );
}

/** Trao đổi trên MR: comment, trả lời và các lần push; mốc ngăn cách cho biết phần nào AI chưa xem. `reviewedAt` trống = chưa review. */
export function DiscussionTab({ mr, mrUrl, reviewedAt }: { mr: MrKey; mrUrl: string; reviewedAt?: string }) {
  const q = useDiscussion(mr);
  const [replying, setReplying] = useState<string | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const since = reviewedAt ?? "";
  const events = timeline(q.data!, since);
  const firstNew = since ? events.findIndex((e) => e.at > since) : -1;
  return (
    <>
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={q.isFetching} onClick={() => void q.refetch()}><RefreshCw className={q.isFetching ? "animate-spin" : ""} />Tải lại</Button>
        <Button variant="ghost" size="sm" onClick={() => window.open(mrUrl, "_blank", "noopener")}><ExternalLink />Mở trên GitLab</Button>
      </div>
      {!events.length && <p className="text-sm text-muted-foreground">Chưa có comment hay commit nào.</p>}
      <ol className="flex flex-col gap-3">
        {events.map((e, i) => (
          <li key={"thread" in e ? e.thread[0]!.id : e.commits[0]!.sha} className="flex flex-col gap-3">
            {i === firstNew && <div className="flex items-center gap-2 text-xs font-medium text-warning-fg"><span className="h-px flex-1 bg-current opacity-30" />Sau lần review {fmtDate(since)}<span className="h-px flex-1 bg-current opacity-30" /></div>}
            {"commits" in e ? (
              <ul className="flex flex-col gap-1 pl-1 text-xs text-muted-foreground">
                {e.commits.map((c) => <li key={c.sha} className="flex items-center gap-2"><GitCommitHorizontal className="size-4 flex-none" aria-hidden="true" /><span className="font-mono">{c.sha.slice(0, 8)}</span><span className="min-w-0 flex-1 truncate">{c.title}</span><span className="flex-none">{fmtDate(c.createdAt)}</span></li>)}
              </ul>
            ) : (
              <div className="flex flex-col gap-3 rounded-lg border bg-card p-3">
                {e.thread[0]!.file && <div className="flex items-center gap-2 text-xs"><span className="min-w-0 truncate font-mono text-muted-foreground">{e.thread[0]!.file}{e.thread[0]!.line ? `:${e.thread[0]!.line}` : ""}</span>{e.thread[0]!.resolved && <Badge variant="success">Đã giải quyết</Badge>}</div>}
                {e.thread.map((n) => <Note key={n.id} n={n} fresh={!!since && n.createdAt > since} />)}
                {replying === e.thread[0]!.threadId
                  ? <Composer mr={mr} threadId={e.thread[0]!.threadId} autoFocus onDone={() => setReplying(null)} />
                  : <button type="button" onClick={() => setReplying(e.thread[0]!.threadId)} className="inline-flex items-center gap-1 self-start pl-[34px] text-xs font-medium text-muted-foreground hover:text-foreground"><Reply className="size-3.5" aria-hidden="true" />Trả lời</button>}
              </div>
            )}
          </li>
        ))}
      </ol>
      <Composer mr={mr} />
    </>
  );
}
