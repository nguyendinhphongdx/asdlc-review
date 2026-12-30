import type { CommentPostDto, CommentSource } from "@mrd/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ExternalLink, LoaderCircle, MessageSquareText, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { openRunStream } from "../../kernel/stream.js";
import { getCommentPosts, getStartedRun } from "./api.js";

const SEEN = "mrd.comments.seenAt";
const SOURCE: Record<CommentSource, string> = { auto: "Tự đăng", manual: "Bạn đăng", agent: "Bạn duyệt trong chat", merge: "Tự merge", merged: "Bạn merge", close: "Bạn đóng" };
/** Tiêu đề thông báo nổi theo loại việc vừa xong. */
const done = (p: CommentPostDto) => (p.source === "merge" ? (p.error ? "Tự merge lỗi" : "Vừa tự merge") : p.source === "merged" ? "Đã merge" : p.source === "close" ? "Đã đóng MR" : p.error ? "Đăng comment lỗi" : "Vừa đăng comment");
const readSeen = () => localStorage.getItem(SEEN) ?? "";
const time = (iso: string) => new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
const day = (iso: string) => {
  const d = new Date(iso).toDateString();
  if (d === new Date().toDateString()) return "Hôm nay";
  return d === new Date(Date.now() - 86_400_000).toDateString() ? "Hôm qua" : new Date(iso).toLocaleDateString("vi-VN");
};

function Post({ p, unread, onOpen }: { p: CommentPostDto; unread: boolean; onOpen: (p: CommentPostDto) => void }) {
  return (
    <li className={cn("relative rounded-lg border p-3", unread && "border-primary/40 bg-primary/5", p.error && "border-danger-fg/40 bg-danger-bg/40")}>
      <button type="button" onClick={() => onOpen(p)} className="block w-full text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring">
        <span className="flex items-start gap-2">
          {p.error ? <TriangleAlert className="mt-0.5 size-4 flex-none text-danger-fg" aria-hidden="true" /> : <MessageSquareText className="mt-0.5 size-4 flex-none text-muted-foreground" aria-hidden="true" />}
          <span className="min-w-0 flex-1 text-sm font-medium">!{p.iid} {p.title}</span>
          <span className="flex-none text-xs tabular-nums text-muted-foreground">{time(p.createdAt)}</span>
        </span>
        <span className="mt-1 block pl-6 text-xs text-muted-foreground">
          {p.repo} · @{p.author} · {SOURCE[p.source]}
          {p.score != null && ` · ${p.score} điểm${p.grade ? ` (${p.grade})` : ""}`}
          {p.issues > 0 && ` · ${p.issues} vấn đề`}
          {p.inlineCount > 0 && ` · ${p.inlineCount} comment theo dòng`}
        </span>
        <span className="mt-1.5 line-clamp-2 block pl-6 text-[13px]">{p.error ? `${p.source === "merge" ? "Merge" : "Đăng"} lỗi: ${p.error}` : p.excerpt}</span>
      </button>
      <a href={p.url ?? p.mrUrl} target="_blank" rel="noreferrer" className="relative z-10 ml-6 mt-1.5 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline">
        {p.url && p.source !== "merged" && p.source !== "close" && p.source !== "merge" ? "Xem comment trên MR" : "Mở MR"}<ExternalLink className="size-3" aria-hidden="true" />
      </a>
    </li>
  );
}

interface Started { runId: string; iid: number; title: string; author: string; how: string }
const HOW: Record<string, string> = { poll: "Tự review", webhook: "Tự review", comment: "Được gọi từ comment", chat: "Bạn yêu cầu trong chat" };

/** Chuông trên thanh đầu trang: nhật ký comment, merge, đóng MR, kèm thông báo nổi khi vừa xong. */
export function CommentNotifications() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(readSeen);
  // Mốc trước khi mở bảng, để vẫn tô được mục mới trong lúc đang đọc.
  const [mark, setMark] = useState(seen);
  const [toasts, setToasts] = useState<CommentPostDto[]>([]);
  const known = useRef<Set<string> | null>(null);
  const q = useQuery({ queryKey: ["comment-posts"], queryFn: getCommentPosts, refetchInterval: 60_000 });
  const posts = q.data ?? [];
  const unread = posts.filter((p) => p.createdAt > seen).length;

  const [started, setStarted] = useState<Started[]>([]);
  useEffect(() => openRunStream({
    onComment: () => void qc.invalidateQueries({ queryKey: ["comment-posts"] }),
    // Lượt chạy ngầm mới vào hàng đợi thì báo; người dùng tự bấm Review thì họ đã biết.
    onRunStatus: (s) => {
      if (s.status !== "queued" || !s.trigger || s.trigger === "manual") return;
      void getStartedRun(s.runId)
        .then((r) => setStarted((l) => [{ runId: s.runId, iid: r.mr.iid, title: r.mr.title, author: r.mr.authorUsername, how: HOW[s.trigger!] ?? "Tự review" }, ...l.filter((x) => x.runId !== s.runId)]))
        .catch(() => undefined);
    },
  }), [qc]);
  useEffect(() => {
    if (!started.length) return;
    const id = setTimeout(() => setStarted([]), 8_000);
    return () => clearTimeout(id);
  }, [started]);

  // Lần tải đầu chỉ ghi nhớ; những dòng xuất hiện sau đó mới bật thông báo nổi (kể cả việc người dùng tự bấm, để biết đã xong).
  useEffect(() => {
    if (!q.data) return;
    const before = known.current;
    known.current = new Set(q.data.map((p) => p.id));
    if (!before) return;
    const fresh = q.data.filter((p) => !before.has(p.id));
    if (fresh.length) setToasts((t) => [...fresh, ...t]);
  }, [q.data]);
  useEffect(() => {
    if (!toasts.length) return;
    const id = setTimeout(() => setToasts([]), 12_000);
    return () => clearTimeout(id);
  }, [toasts]);

  const show = () => {
    setMark(seen);
    setOpen(true);
    setToasts([]);
    const now = new Date().toISOString();
    localStorage.setItem(SEEN, now);
    setSeen(now);
  };
  // Bấm thông báo hệ điều hành gộp nhiều MR thì app mở thẳng bảng này.
  useEffect(() => {
    if (!params.has("comments")) return;
    show();
    setParams((p) => { p.delete("comments"); return p; }, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (p: CommentPostDto) => {
    setOpen(false);
    setToasts([]);
    if (p.runId) navigate(`/reviews/${p.runId}`);
    else window.open(p.url ?? p.mrUrl, "_blank", "noreferrer");
  };
  const groups = posts.reduce<[string, CommentPostDto[]][]>((acc, p) => {
    const d = day(p.createdAt), last = acc.at(-1);
    if (last?.[0] === d) last[1].push(p);
    else acc.push([d, [p]]);
    return acc;
  }, []);

  return (
    <>
      <Button variant="ghost" size="icon" className="relative" onClick={show} aria-label={unread ? `Việc app đã làm, ${unread} mục mới` : "Việc app đã làm"}>
        <Bell />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="gap-0 overflow-y-auto">
          <div className="flex flex-col gap-1 p-4">
            <SheetTitle>Việc app đã làm</SheetTitle>
            <SheetDescription>Comment đã đăng, MR đã merge hoặc đóng, mới nhất trước</SheetDescription>
          </div>
          <div className="flex flex-col gap-4 px-4 pb-6">
            {q.isError && <p className="text-sm text-danger-fg">Không tải được danh sách.</p>}
            {q.data && !posts.length && <p className="text-sm text-muted-foreground">Chưa có gì. Mỗi lần comment, merge hoặc đóng MR sẽ hiện ở đây.</p>}
            {groups.map(([d, list]) => (
              <section key={d}>
                <h3 className="mb-2 text-xs font-medium text-muted-foreground">{d} · {list.length}</h3>
                <ul className="flex flex-col gap-2">{list.map((p) => <Post key={p.id} p={p} unread={p.createdAt > mark} onOpen={go} />)}</ul>
              </section>
            ))}
          </div>
        </SheetContent>
      </Sheet>
      <div className="fixed bottom-4 right-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
      {started.length > 0 && !open && (
        <div role="status" className="rounded-lg border bg-card p-3 text-card-foreground shadow-lg">
          <div className="flex items-start gap-2">
            <LoaderCircle className="mt-0.5 size-4 flex-none animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
            <p className="min-w-0 flex-1 text-sm font-medium">{started.length === 1 ? "AI bắt đầu review" : `AI bắt đầu review ${started.length} MR`}</p>
            <button type="button" onClick={() => setStarted([])} aria-label="Đóng thông báo" className="rounded text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
          </div>
          <ul className="mt-1.5 flex flex-col gap-1 pl-6">
            {started.slice(0, 3).map((s) => (
              <li key={s.runId}>
                <button type="button" onClick={() => { setStarted([]); navigate(`/reviews/${s.runId}`); }} className="block w-full text-left hover:underline">
                  <span className="block truncate text-[13px]">!{s.iid} {s.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">@{s.author} · {s.how}</span>
                </button>
              </li>
            ))}
          </ul>
          {started.length > 3 && <p className="mt-1 pl-6 text-xs text-muted-foreground">và {started.length - 3} MR nữa</p>}
        </div>
      )}
      {toasts.length > 0 && !open && (
        <div role="status" className="rounded-lg border bg-card p-3 text-card-foreground shadow-lg">
          <div className="flex items-start gap-2">
            {toasts.some((p) => p.error) ? <TriangleAlert className="mt-0.5 size-4 flex-none text-danger-fg" aria-hidden="true" /> : <MessageSquareText className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" />}
            <p className="min-w-0 flex-1 text-sm font-medium">
              {toasts.length > 1 ? `${toasts.length} việc vừa xong` : done(toasts[0]!)}
            </p>
            <button type="button" onClick={() => setToasts([])} aria-label="Đóng thông báo" className="rounded text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
          </div>
          <ul className="mt-1.5 flex flex-col gap-1 pl-6">
            {toasts.slice(0, 3).map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => go(p)} className="block w-full text-left hover:underline">
                  <span className="block truncate text-[13px]">!{p.iid} {p.title}</span>
                  <span className={cn("block truncate text-xs", p.error ? "text-danger-fg" : "text-muted-foreground")}>@{p.author} · {p.repo}{p.score != null && ` · ${p.score} điểm`}{p.error && " · lỗi"}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={show} className="ml-6 mt-2 text-xs font-medium text-primary hover:underline">{toasts.length > 3 ? `Xem tất cả (+${toasts.length - 3} nữa)` : "Xem tất cả"}</button>
        </div>
      )}
      </div>
    </>
  );
}
