import type { SyncConflictDto, SyncResultDto, SyncStatusDto, SyncVersionDto } from "@mrd/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { InlineConfirm } from "../../kernel/confirm.js";
import { ErrorBox, Loading, PageHeader } from "../../kernel/page.js";
import { claimRunner, discardLocal, disconnectSync, getSync, mergeSync, pullSync, pushSync, restoreSync, setAutoSync } from "./api.js";
import { Backup } from "./backup.js";
import { Conflicts } from "./conflicts.js";
import { VersionGraph } from "./graph.js";
import { Setup } from "./setup.js";
import { STATE } from "./state.js";

export function SyncPage() {
  const q = useQuery({ queryKey: ["sync"], queryFn: () => getSync() });
  return (
    <>
      <PageHeader title="Đồng bộ" description="Làm tiếp trên máy khác qua một repo git riêng tư của bạn" />
      {q.isPending ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : q.data.state === "off" ? <Setup machineName={q.data.machine.name} /> : <Connected s={q.data} />}
      <Backup />
    </>
  );
}

function Connected({ s }: { s: SyncStatusDto }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState("");
  const [conflicts, setConflicts] = useState<SyncConflictDto[] | null>(null);
  const [confirm, setConfirm] = useState<"restore" | "disconnect" | "discard" | null>(null);
  const act = useMutation({
    mutationFn: (fn: () => Promise<SyncResultDto | unknown>) => fn(),
    onSuccess: (r) => {
      const result = r as Partial<SyncResultDto> | undefined;
      setConflicts(result?.conflicts ?? null);
      setConfirm(null);
      // Dữ liệu có thể đã đổi cả loạt: đọc lại mọi thứ.
      void qc.invalidateQueries();
    },
    onError: () => setConfirm(null),
  });
  const state = STATE[s.state];
  const selected = s.versions.find((v) => v.id === picked) ?? s.versions[0];
  const message = (act.data as Partial<SyncResultDto> | undefined)?.message;
  const main = s.state === "behind" ? { label: "Lấy về", run: pullSync } : s.state === "diverged" ? { label: "Trộn", run: () => mergeSync({}) } : s.state === "ahead" ? { label: "Đẩy lên", run: pushSync } : s.state === "error" ? { label: "Thử lại", run: () => getSync(true) } : null;
  const tag = (v: SyncVersionDto, i: number) => (i === 0 ? <Badge variant="secondary" className="flex-none">{s.state === "behind" || s.state === "diverged" ? "mới trên repo" : "mới nhất"}</Badge> : !v.restorable ? <span className="flex-none text-[11px] text-muted-foreground">đã dọn</span> : null);
  return (
    <>
      <Card className="gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2"><Badge variant={state.variant}>{state.label}</Badge><span className="text-[13px] text-muted-foreground">{state.hint}</span></div>
            <p className="mt-1 truncate font-mono text-xs text-muted-foreground">{s.url} · nhánh {s.branch}</p>
          </div>
          <div className="flex gap-2">
            {(s.state === "ahead" || s.state === "diverged") && s.versions.length > 0 && <Button variant="outline" disabled={act.isPending} onClick={() => setConfirm("discard")}>Bỏ thay đổi máy này</Button>}
            {main && <Button disabled={act.isPending} onClick={() => act.mutate(main.run)}>{act.isPending ? "Đang làm…" : main.label}</Button>}
          </div>
        </div>
        {s.pending.length > 0 && <div className="text-[13px]"><span className="font-medium">Chưa đẩy:</span><ul className="list-disc pl-5 text-muted-foreground">{s.pending.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        {confirm === "discard" && <InlineConfirm message={`Bỏ ${s.pending.length ? `các thay đổi chưa đẩy (${s.pending.join(" · ")})` : "thay đổi chưa đẩy"} và lấy nguyên bản trên repo? Chỉ máy này đổi, có sao lưu trước.`} confirmLabel="Bỏ và lấy bản repo" pending={act.isPending} onConfirm={() => act.mutate(discardLocal)} onCancel={() => setConfirm(null)} />}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-3 text-[13px]">
          <span>Tự review và merge: <span className="font-medium">{!s.runner || s.runner.isMe ? "máy này" : s.runner.name}</span></span>
          {s.runner && !s.runner.isMe && <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate(claimRunner)}>Chuyển sang máy này</Button>}
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-primary" checked={s.autoSync} onChange={(e) => act.mutate(() => setAutoSync(e.target.checked))} />Tự đồng bộ (tự lấy và tự đẩy)</label>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setConfirm("disconnect")}>Ngắt kết nối</Button>
        </div>
        {confirm === "disconnect" && <InlineConfirm message="Ngắt đồng bộ trên máy này? Dữ liệu trên máy và trên repo vẫn giữ nguyên." confirmLabel="Ngắt" onConfirm={() => act.mutate(disconnectSync)} onCancel={() => setConfirm(null)} />}
        {s.error && <ErrorBox error={new Error(s.error)} />}
        {act.error && <ErrorBox error={act.error} />}
        {message && !conflicts && <p role="status" className="text-[13px] text-success-fg">{message}</p>}
      </Card>
      {conflicts && <Conflicts list={conflicts} pending={act.isPending} onApply={(c) => act.mutate(() => mergeSync(c))} onCancel={() => setConflicts(null)} />}
      {s.versions.length > 0 && selected && (
        <Card className="gap-3 p-5">
          <h3 className="text-[15px] font-semibold">Lịch sử phiên bản</h3>
          <div className="max-h-[420px] overflow-y-auto"><VersionGraph versions={s.versions} selected={selected.id} onSelect={(id) => { setPicked(id); setConfirm(null); }} tag={tag} /></div>
          <div className="rounded-lg bg-muted p-3 text-[13px]">
            <ul className="list-disc pl-5">{selected.summary.map((x) => <li key={x}>{x}</li>)}</ul>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {selected.restorable ? <Button size="sm" variant="outline" disabled={act.isPending || s.state === "behind" || s.state === "diverged"} onClick={() => setConfirm("restore")}>Khôi phục bản này</Button> : <span className="text-muted-foreground">Dữ liệu bản này đã được dọn (chỉ giữ 10 bản gần nhất).</span>}
              {(s.state === "behind" || s.state === "diverged") && <span className="text-muted-foreground">Lấy hoặc trộn bản mới trước khi khôi phục.</span>}
            </div>
            {confirm === "restore" && <div className="mt-2"><InlineConfirm message="Đưa dữ liệu về bản này? Bản hiện tại được sao lưu trên máy, lịch sử không bị xoá." confirmLabel="Khôi phục" pending={act.isPending} onConfirm={() => act.mutate(() => restoreSync(selected.id))} onCancel={() => setConfirm(null)} /></div>}
          </div>
        </Card>
      )}
    </>
  );
}
