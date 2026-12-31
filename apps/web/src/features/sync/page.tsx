import type { SyncConflictDto, SyncResultDto, SyncStatusDto, SyncVersionDto } from "@mrd/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fmtDate } from "../../kernel/format.js";
import { ErrorBox, Loading, PageHeader } from "../../kernel/page.js";
import { claimRunner, discardLocal, disconnectSync, exportVersion, getSync, mergeSync, pullSync, pushSync, restoreSync, setAutoSync } from "./api.js";
import { Backup } from "./backup.js";
import { Conflicts } from "./conflicts.js";
import { ActionDialog, DiffDialog } from "./dialogs.js";
import { downloadBackup } from "./download.js";
import { VersionGraph } from "./graph.js";
import { SettingsCard } from "./settings-card.js";
import { Setup } from "./setup.js";
import { STATE } from "./state.js";
import type { MenuAction } from "./version-menu.js";

const Heading = ({ children }: { children: string }) => <h2 className="-mb-2 text-[15px] font-semibold">{children}</h2>;

export function SyncPage() {
  const q = useQuery({ queryKey: ["sync"], queryFn: () => getSync() });
  return (
    <>
      <PageHeader title="Đồng bộ" description="Làm tiếp trên máy khác qua một repo git riêng tư của bạn" />
      {q.isPending ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : q.data.state === "off" ? <Setup machineName={q.data.machine.name} /> : <Connected s={q.data} />}
      <Heading>Sao lưu</Heading>
      <Backup />
    </>
  );
}

type Dialog = { kind: "discard" | "disconnect" } | { kind: "restore" | "export" | "diff"; v: SyncVersionDto };

function Connected({ s }: { s: SyncStatusDto }) {
  const qc = useQueryClient();
  const [conflicts, setConflicts] = useState<SyncConflictDto[] | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = useCallback(() => setDialog(null), []);
  const act = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: (r) => {
      setConflicts((r as Partial<SyncResultDto> | undefined)?.conflicts ?? null);
      setDialog(null);
      // Dữ liệu có thể đã đổi cả loạt: đọc lại mọi thứ.
      void qc.invalidateQueries();
    },
  });
  const run = (fn: () => Promise<unknown>) => act.mutate(fn);
  const ask = (d: Dialog) => { act.reset(); setDialog(d); };
  const state = STATE[s.state];
  const message = (act.data as Partial<SyncResultDto> | undefined)?.message;
  const main = s.state === "behind" ? { label: "Lấy về", run: pullSync } : s.state === "diverged" ? { label: "Trộn", run: () => mergeSync({}) } : s.state === "ahead" ? { label: "Đẩy lên", run: pushSync } : s.state === "error" ? { label: "Thử lại", run: () => getSync(true) } : null;
  const canDiscard = (s.state === "ahead" || s.state === "diverged") && s.versions.length > 0;
  const onMenu = (a: MenuAction, v: SyncVersionDto | null) => {
    if (a === "push") run(pushSync);
    else if (a === "pull") run(pullSync);
    else if (a === "merge") run(() => mergeSync({}));
    else if (a === "discard") ask({ kind: "discard" });
    else if (v && a === "copy") run(async () => { await navigator.clipboard.writeText(v.id); return { message: `Đã chép mã ${v.id}` }; });
    else if (v && (a === "diff" || a === "restore" || a === "export")) ask({ kind: a, v });
  };
  const common = { pending: act.isPending, error: act.error, onClose: close };
  return (
    <>
      <Card className="gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2"><Badge variant={state.variant}>{state.label}</Badge><span className="text-sm font-medium">{state.hint}</span></div>
            {canDiscard && s.pending.length > 0 && <p className="mt-1 line-clamp-2 text-[13px] text-muted-foreground">{s.pending.join(" · ")}</p>}
          </div>
          <div className="flex gap-2">
            {canDiscard && <Button variant="outline" disabled={act.isPending} onClick={() => ask({ kind: "discard" })}>Bỏ thay đổi</Button>}
            {main && <Button disabled={act.isPending} onClick={() => run(main.run)}>{act.isPending ? "Đang làm…" : main.label}</Button>}
          </div>
        </div>
        {s.error && <ErrorBox error={new Error(s.error)} />}
        {act.error && !dialog && <ErrorBox error={act.error} />}
        {message && !conflicts && <p role="status" className="text-[13px] text-success-fg">{message}</p>}
      </Card>
      {conflicts && <Conflicts list={conflicts} pending={act.isPending} onApply={(c) => run(() => mergeSync(c))} onCancel={() => setConflicts(null)} />}

      <Heading>Cài đặt</Heading>
      <SettingsCard s={s} pending={act.isPending} onAuto={(min) => run(() => setAutoSync(min === null ? { autoSync: false } : { autoSync: true, pushEveryMin: min }))} onClaim={() => run(claimRunner)} onDisconnect={() => ask({ kind: "disconnect" })} />

      {s.versions.length > 0 && <><Heading>Lịch sử</Heading><Card className="p-4"><VersionGraph s={s} onAction={onMenu} /></Card></>}

      {dialog?.kind === "discard" && <ActionDialog {...common} destructive title="Bỏ thay đổi chưa đẩy?" description="Lấy nguyên bản mới nhất trên repo. Chỉ máy này đổi, dữ liệu vừa bỏ được sao lưu trên máy." confirmLabel="Bỏ thay đổi" onConfirm={() => run(discardLocal)} />}
      {dialog?.kind === "disconnect" && <ActionDialog {...common} destructive title="Ngắt đồng bộ trên máy này?" description="Dữ liệu trên máy và trên repo vẫn giữ nguyên." confirmLabel="Ngắt kết nối" onConfirm={() => run(disconnectSync)} />}
      {dialog?.kind === "restore" && <ActionDialog {...common} destructive title={`Khôi phục bản ${fmtDate(dialog.v.at)}?`} description="Đưa dữ liệu về bản này và đẩy thành một bản mới. Dữ liệu hiện tại được sao lưu trên máy, lịch sử không bị xoá." confirmLabel="Khôi phục" onConfirm={() => run(() => restoreSync(dialog.v.id))} />}
      {dialog?.kind === "export" && <ActionDialog {...common} password="required" hint="Từ 8 ký tự. Cần mật khẩu này khi khôi phục từ file." title="Xuất bản này ra file" description={`${dialog.v.machine.name}, ${fmtDate(dialog.v.at)}. File được mã hoá bằng mật khẩu bạn đặt.`} confirmLabel="Xuất file" onConfirm={(p) => run(async () => { downloadBackup((await exportVersion(dialog.v.id, p)).data, `-${dialog.v.id.slice(0, 8)}`); return { message: "Đã xuất phiên bản ra file" }; })} />}
      {dialog?.kind === "diff" && <DiffDialog version={dialog.v} onClose={close} />}
    </>
  );
}
