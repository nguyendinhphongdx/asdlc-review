import type { LeaderboardRow } from "@mrd/contracts";
import { ArrowRight, Crown, Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const SHOWN = 8;
/** Vàng, bạc, đồng: màu huy chương, giữ nguyên ở cả hai chế độ. */
const PLACES = [
  { medal: "#f5b301", step: "h-28", avatar: "size-16 text-lg", order: "order-2" },
  { medal: "#9aa7b8", step: "h-20", avatar: "size-12", order: "order-1" },
  { medal: "#d07c3f", step: "h-14", avatar: "size-12", order: "order-3" },
];
const score = (v: number | null) => (v == null ? "–" : Math.round(v));
const tint = (color: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, transparent)`;
const Name = ({ r, className }: { r: LeaderboardRow; className?: string }) =>
  r.memberId ? <Link to={`/members/${r.memberId}`} className={cn("truncate font-medium hover:underline", className)}>{r.name}</Link> : <span className={cn("truncate font-medium", className)}>{r.name}</span>;

function Gain({ value }: { value: number | null }) {
  if (!value) return <span className="text-muted-foreground">–</span>;
  return <span className={value > 0 ? "text-success-fg" : "text-danger-fg"}>{value > 0 ? "▲" : "▼"} {Math.abs(Math.round(value))}</span>;
}

/** Một bậc của bục: ảnh đại diện đứng trên bậc cao thấp theo hạng. */
function Step({ r, place }: { r: LeaderboardRow; place: number }) {
  const p = PLACES[place]!;
  return (
    <li className={cn("flex min-w-0 flex-1 flex-col items-center justify-end", p.order)}>
      {place === 0 && <Crown className="mb-1 size-6 motion-safe:animate-bounce" style={{ color: p.medal, fill: tint(p.medal, 45), animationIterationCount: 3 }} aria-hidden="true" />}
      <span className="rounded-full p-1" style={{ background: `conic-gradient(from 210deg, ${p.medal}, ${tint(p.medal, 25)}, ${p.medal})`, boxShadow: place === 0 ? `0 0 28px ${tint(p.medal, 55)}` : undefined }}>
        <span className="block rounded-full bg-card p-0.5"><Avatar name={r.name} className={p.avatar} /></span>
      </span>
      <Name r={r} className="mt-1.5 max-w-full text-sm" />
      <span className="text-[11px] text-muted-foreground">{r.mrCount} MR · <Gain value={r.improvement} /></span>
      <div className={cn("relative mt-2 flex w-full flex-col items-center justify-center overflow-hidden rounded-t-lg border border-b-0", p.step)}
        style={{ background: `linear-gradient(to bottom, ${tint(p.medal, 34)}, ${tint(p.medal, 4)})`, borderColor: tint(p.medal, 55) }}>
        <span aria-hidden="true" className="absolute -bottom-3 right-1 text-6xl font-black leading-none opacity-15" style={{ color: p.medal }}>{place + 1}</span>
        <span className="sr-only">Hạng {place + 1}, điểm</span>
        <b className={cn("tabular-nums leading-none", place === 0 ? "text-4xl" : "text-2xl")}>{score(r.rankScore)}</b>
      </div>
    </li>
  );
}

/** Ba người dẫn đầu đứng trên bục, những người tiếp theo là danh sách có thanh điểm; thứ tự như trang Bảng xếp hạng. */
export function Leaders({ rows, days, className }: { rows: LeaderboardRow[]; days: number; className?: string }) {
  const ranked = rows.filter((r) => r.rankScore != null).slice(0, SHOWN);
  const top = ranked.slice(0, 3), rest = ranked.slice(3);
  return (
    <Card className={cn("min-w-0 gap-4", className)}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2"><Trophy className="size-4" style={{ color: PLACES[0]!.medal }} aria-hidden="true" />Bảng xếp hạng {days} ngày</CardTitle>
          <Link to="/leaderboard" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Xem đầy đủ<ArrowRight className="size-3.5" /></Link>
        </div>
        <CardDescription>Theo điểm lần review đầu, đã cân theo số MR nên ít MR không tự vọt lên đầu</CardDescription>
      </CardHeader>
      <CardContent className="grid flex-1 items-end gap-6 md:grid-cols-2">
        {!ranked.length ? <p className="text-sm text-muted-foreground">Chưa có ai được chấm điểm trong khoảng này.</p> : (
          <>
            <ol className="flex items-end gap-2 border-b">{top.map((r, i) => <Step key={r.memberId ?? r.name} r={r} place={i} />)}</ol>
            {rest.length > 0 && (
              <ol start={4} className="flex flex-col self-center">
                {rest.map((r, i) => (
                  <li key={r.memberId ?? r.name} className="flex items-center gap-2 border-t py-1.5 text-[13px] first:border-t-0">
                    <span className="w-4 flex-none text-xs tabular-nums text-muted-foreground">{i + 4}</span>
                    <Avatar name={r.name} className="size-[22px] flex-none text-[10px]" />
                    <span className="w-24 flex-none truncate"><Name r={r} /></span>
                    <span className="h-1.5 min-w-0 flex-1 rounded-full bg-secondary" aria-hidden="true"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, r.rankScore!)}%`, background: "var(--chart-1)" }} /></span>
                    <span className="w-10 flex-none text-right text-xs tabular-nums"><Gain value={r.improvement} /></span>
                    <b className="w-7 flex-none text-right tabular-nums">{score(r.rankScore)}</b>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
