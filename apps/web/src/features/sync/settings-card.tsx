import type { SyncStatusDto } from "@mrd/contracts";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/input";

const PUSH_EVERY: [number, string][] = [[5, "5 phút"], [10, "10 phút"], [30, "30 phút"], [60, "1 giờ"], [180, "3 giờ"], [360, "6 giờ"], [720, "12 giờ"], [1440, "1 ngày"]];

/** Một dòng: tên và giải thích bên trái, một điều khiển bên phải. */
export const Line = ({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 border-t py-3 first:border-t-0">
    <div className="min-w-0"><div className="text-sm font-medium">{title}</div>{hint && <div className="break-words text-[13px] text-muted-foreground">{hint}</div>}</div>
    <div className="flex-none text-[13px] text-muted-foreground">{children}</div>
  </div>
);

export function SettingsCard({ s, pending, onAuto, onClaim, onDisconnect }: { s: SyncStatusDto; pending: boolean; onAuto: (minutes: number | null) => void; onClaim: () => void; onDisconnect: () => void }) {
  const every = PUSH_EVERY.find(([m]) => m === s.pushEveryMin)?.[1] ?? `${s.pushEveryMin} phút`;
  const options = PUSH_EVERY.some(([m]) => m === s.pushEveryMin) ? PUSH_EVERY : [...PUSH_EVERY, [s.pushEveryMin, every] as [number, string]].sort((a, b) => a[0] - b[0]);
  const mine = !s.runner || s.runner.isMe;
  return (
    <Card className="gap-0 px-5 py-1">
      <Line title="Tự đồng bộ lên git" hint={s.autoSync ? `Có thay đổi thì tự đẩy, mỗi ${every} một lần. Máy khác có bản mới thì tự lấy về` : "Chỉ đồng bộ khi bạn bấm nút"}>
        <Select aria-label="Tự đồng bộ lên git" disabled={pending} value={s.autoSync ? s.pushEveryMin : ""} onChange={(e) => onAuto(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Tắt</option>
          {options.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
        </Select>
      </Line>
      <Line title="Máy tự review và merge" hint="Chỉ một máy làm việc này để không comment trùng">
        <span className="flex items-center gap-3">{mine ? "Máy này" : s.runner!.name}{!mine && <Button size="sm" variant="outline" disabled={pending} onClick={onClaim}>Chuyển sang máy này</Button>}</span>
      </Line>
      <Line title="Repo" hint={`${s.url}, nhánh ${s.branch}`}><Button size="sm" variant="outline" onClick={onDisconnect}>Ngắt kết nối</Button></Line>
    </Card>
  );
}
