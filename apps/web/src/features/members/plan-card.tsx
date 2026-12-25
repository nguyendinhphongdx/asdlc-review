import type { MemberPlanDto } from "@mrd/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtDate } from "../../kernel/format.js";

/** Một kế hoạch đã lập, kèm kết quả theo dõi trên các MR sau ngày lập. */
export function PlanCard({ plan, onDelete }: { plan: MemberPlanDto; onDelete: () => void }) {
  const seen = new Map(plan.followUp.focus.map((f) => [f.key, f.seen]));
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Kế hoạch ngày {fmtDate(plan.createdAt)}</CardTitle>
          <CardDescription>Dựa trên {plan.basedOnMrs} MR · AI soạn, bạn kiểm tra lại trước khi trao đổi{plan.followUp.mrs > 0 ? ` · từ đó có ${plan.followUp.mrs} MR mới` : ""}</CardDescription>
        </div>
        <Button size="sm" variant="outline" onClick={onDelete}>Xoá</Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <p>{plan.summary}</p>
        {plan.strengths.length > 0 && <div><div className="font-medium">Đang làm tốt</div><ul className="list-disc pl-5">{plan.strengths.map((s) => <li key={s}>{s}</li>)}</ul></div>}
        {plan.focus.map((f, i) => (
          <div key={f.title} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-2 font-medium">
              {i + 1}. {f.title}
              {f.key && plan.followUp.mrs > 0 && <Badge variant={seen.get(f.key) ? "warning" : "success"}>{seen.get(f.key) ? `còn gặp ở ${seen.get(f.key)}/${plan.followUp.mrs} MR mới` : "chưa gặp lại"}</Badge>}
            </div>
            <p className="mt-1 text-muted-foreground">{f.why}</p>
            <ul className="mt-2 list-disc pl-5">{f.actions.map((a) => <li key={a}>{a}</li>)}</ul>
            {f.signal && <p className="mt-2 text-xs text-muted-foreground">Dấu hiệu đã tiến bộ: {f.signal}</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
