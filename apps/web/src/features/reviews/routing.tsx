import type { RoutingDto, RoutingReasonDto } from "@mrd/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Route } from "lucide-react";
import { Tip } from "@/kernel/tip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { setRoutingWrong } from "./api.js";

const CHANGE = { docs: "chỉ sửa tài liệu", tests: "chỉ thêm test", "small-code": "code nhỏ, giữ nguyên hành vi", other: "" } as const;
export const LANE_LABEL = { routine: "Thường quy", human: "Cần người" } as const;

/** Nhãn luồng xử lý; di chuột xem lý do. */
export function LaneBadge({ routing }: { routing: RoutingDto }) {
  const why = routing.lane === "routine" ? CHANGE[routing.change] : routing.reasons.map((r) => r.text.replace(/`/g, "")).join(" · ");
  return (
    <Tip text={why}><span tabIndex={0} className="inline-flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Badge variant={routing.lane === "routine" ? "success" : "secondary"}>{LANE_LABEL[routing.lane]}</Badge>
    </span></Tip>
  );
}

const Text = ({ text }: { text: string }) => <>{text.split("`").map((t, i) => (i % 2 ? <code key={i} className="font-mono text-xs break-all">{t}</code> : t))}</>;

function Reasons({ title, items }: { title: string; items: RoutingReasonDto[] }) {
  return (
    <div>
      <div className="text-[13px] font-medium">{title}</div>
      <ul className="mt-1 list-disc pl-5 text-[13px] text-muted-foreground">{items.map((r, i) => <li key={`${r.code}-${i}`}><Text text={r.text} /></li>)}</ul>
    </div>
  );
}

/** Vì sao MR này cần người hay không. Luồng quyết định app tự comment hay chỉ lưu nháp (cài ở từng repo). */
export function RoutingCard({ runId, routing, wrong }: { runId: string; routing: RoutingDto | null; wrong: boolean }) {
  const qc = useQueryClient();
  const mark = useMutation({ mutationFn: (v: boolean) => setRoutingWrong(runId, v), onSuccess: () => qc.invalidateQueries({ queryKey: ["run", runId] }) });
  if (!routing) return null;
  const routine = routing.lane === "routine";
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center gap-2">
        <Route className="size-4 text-muted-foreground" aria-hidden="true" />
        <CardTitle>Luồng xử lý</CardTitle>
        <LaneBadge routing={routing} />
        {!routine && routing.eligible && <Badge variant="info">Đủ điều kiện thường quy</Badge>}
        <Button variant="ghost" size="sm" className="ml-auto" aria-pressed={wrong} disabled={mark.isPending} onClick={() => mark.mutate(!wrong)}>{wrong ? "Đã đánh dấu xếp sai" : "Xếp sai luồng?"}</Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {routine && <p className="text-sm">MR {CHANGE[routing.change]}, không chạm vùng nhạy cảm nên không bắt buộc có người review.</p>}
        {routing.reasons.length > 0 && <Reasons title="Vì sao cần người" items={routing.reasons} />}
        {routing.blocking.length > 0 ? <Reasons title="Chưa đạt vì" items={routing.blocking} /> : <p className="text-[13px] text-success-fg">Không còn vấn đề nào từ mức major trở lên.</p>}
        <p className="text-xs text-muted-foreground">Luồng quyết định app tự comment hay chỉ lưu nháp, chưa ảnh hưởng tới tự merge. Luật: framework {routing.policy.framework} v{routing.policy.version}.</p>
      </CardContent>
    </Card>
  );
}
