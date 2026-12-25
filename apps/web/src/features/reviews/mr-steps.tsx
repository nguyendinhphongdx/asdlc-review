import type { MrSteps } from "@mrd/contracts";
import { Check } from "lucide-react";
import { Tip } from "@/kernel/tip";
import { cn } from "@/lib/utils";

export const STEPS: { key: keyof MrSteps; label: string; done: string; todo: string }[] = [
  { key: "ai", label: "AI", done: "AI đã review commit hiện tại", todo: "AI chưa review commit này" },
  { key: "human", label: "Bạn", done: "Bạn đã xác nhận xem", todo: "Bạn chưa xác nhận xem" },
  { key: "comment", label: "Comment", done: "Đã đăng comment lên MR", todo: "Chưa đăng comment" },
  { key: "merged", label: "Merge", done: "Đã merge", todo: "Chưa merge" },
];

/** Bốn mốc của một MR, mốc xong có dấu tích: liếc là biết đang dừng ở đâu. */
export function MrStepsBar({ steps }: { steps: MrSteps }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {STEPS.map((s) => (
        <Tip key={s.key} text={steps[s.key] ? s.done : s.todo}><span tabIndex={0} className={cn("inline-flex h-5 items-center gap-0.5 rounded border px-1.5 text-[11px] font-medium", steps[s.key] ? "border-transparent bg-success-bg text-success-fg" : "border-dashed text-muted-foreground")}>
          {steps[s.key] && <Check className="size-3" aria-hidden="true" />}{s.label}<span className="sr-only">{steps[s.key] ? ": xong" : ": chưa"}</span>
        </span></Tip>
      ))}
    </span>
  );
}
