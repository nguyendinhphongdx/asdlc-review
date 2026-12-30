import type { SyncConflictDto } from "@mrd/contracts";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Choices = Record<string, "mine" | "theirs">;
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "(trống)" : typeof v === "boolean" ? (v ? "bật" : "tắt") : String(v).slice(0, 300));

/** Chỉ những thứ cả hai máy cùng sửa. Chưa chọn đủ và bấm áp dụng thì không có gì thay đổi. */
export function Conflicts({ list, pending, onApply, onCancel }: { list: SyncConflictDto[]; pending: boolean; onApply: (c: Choices) => void; onCancel: () => void }) {
  const [choices, setChoices] = useState<Choices>({});
  const left = list.filter((c) => !choices[c.id]).length;
  const all = (side: "mine" | "theirs") => setChoices(Object.fromEntries(list.map((c) => [c.id, side])));
  return (
    <Card className="gap-3 border-warning p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="text-[15px] font-semibold">{list.length} chỗ cả hai máy cùng sửa</h3><p className="text-[13px] text-muted-foreground">Phần còn lại đã tự gộp được. Chưa có gì thay đổi cho tới khi bạn áp dụng.</p></div>
        <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => all("mine")}>Lấy hết máy này</Button><Button size="sm" variant="outline" onClick={() => all("theirs")}>Lấy hết máy kia</Button></div>
      </div>
      <ul className="flex flex-col gap-3">
        {list.map((c) => (
          <li key={c.id}>
            <div className="mb-1.5 text-[13px] font-medium">{c.label}: {c.title}{c.kind === "delete" && " (một bên đã xoá)"}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(["mine", "theirs"] as const).map((side) => (
                <button key={side} type="button" aria-pressed={choices[c.id] === side} onClick={() => setChoices({ ...choices, [c.id]: side })} className={cn("rounded-lg border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", choices[c.id] === side ? "border-primary bg-info-bg" : "hover:bg-accent")}>
                  <span className="text-xs text-muted-foreground">{side === "mine" ? "Máy này" : "Máy kia"}</span>
                  {c.fields.map((f) => <span key={f.name} className="mt-1 block break-words text-[13px]"><span className="font-mono text-[11px] text-muted-foreground">{f.name}</span> {show(f[side])}</span>)}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending || left > 0} onClick={() => onApply(choices)}>Áp dụng và đẩy</Button>
        <Button variant="ghost" onClick={onCancel}>Huỷ</Button>
        {left > 0 && <span className="text-xs text-muted-foreground">Còn {left} chỗ chưa chọn</span>}
      </div>
    </Card>
  );
}
