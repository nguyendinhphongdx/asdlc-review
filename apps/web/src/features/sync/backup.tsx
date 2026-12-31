import type { SyncBackupDto, SyncResultDto } from "@mrd/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fmtDate } from "../../kernel/format.js";
import { exportData, getBackups, importData, restoreBackup } from "./api.js";
import { ActionDialog } from "./dialogs.js";
import { downloadBackup } from "./download.js";
import { Line } from "./settings-card.js";

const REASON: Record<SyncBackupDto["reason"], string> = { pull: "Trước khi lấy bản mới", merge: "Trước khi trộn", restore: "Trước khi khôi phục phiên bản", discard: "Trước khi bỏ thay đổi", import: "Trước khi khôi phục từ file", backup: "Trước khi lấy lại bản sao lưu" };
type Dialog = { kind: "export" } | { kind: "import"; file: File } | { kind: "local"; backup: SyncBackupDto };

/** Sao lưu ra file, khôi phục từ file và lấy lại bản app tự sao lưu; không cần repo. */
export function Backup() {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [listed, setListed] = useState(false);
  const close = useCallback(() => setDialog(null), []);
  const q = useQuery({ queryKey: ["sync-backups"], queryFn: getBackups });
  const act = useMutation({ mutationFn: (fn: () => Promise<Pick<SyncResultDto, "message">>) => fn(), onSuccess: () => { setDialog(null); void qc.invalidateQueries(); } });
  const ask = (d: Dialog) => { act.reset(); setDialog(d); };
  const common = { pending: act.isPending, error: act.error, onClose: close };
  const count = q.data?.length ?? 0;
  return (
    <Card className="gap-0 px-5 py-1">
      <Line title="Lưu ra file" hint="Toàn bộ dữ liệu, trừ token. File được mã hoá bằng mật khẩu bạn đặt"><Button size="sm" variant="outline" onClick={() => ask({ kind: "export" })}>Xuất file</Button></Line>
      <Line title="Khôi phục từ file" hint="Thay toàn bộ dữ liệu trên máy này, bản cũ được sao lưu">
        <Button size="sm" variant="outline" onClick={() => input.current?.click()}>Chọn file</Button>
        <input ref={input} type="file" accept=".bak" aria-label="File sao lưu" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) ask({ kind: "import", file }); }} />
      </Line>
      <Line title="Bản tự sao lưu trên máy" hint="App tự lưu trước mỗi lần thay dữ liệu">{count ? <Button size="sm" variant="outline" aria-expanded={listed} onClick={() => setListed(!listed)}>{listed ? "Ẩn" : `Xem ${count} bản`}</Button> : "Chưa có bản nào"}</Line>
      {listed && count > 0 && (
        <ul className="mb-3 max-h-60 divide-y overflow-y-auto rounded-md bg-muted px-3 text-[13px]">
          {q.data!.map((x) => (
            <li key={x.name} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate">{REASON[x.reason]} <span className="text-muted-foreground">· {fmtDate(x.at)}</span></span>
              <Button size="sm" variant="ghost" onClick={() => ask({ kind: "local", backup: x })}>Lấy lại</Button>
            </li>
          ))}
        </ul>
      )}
      {act.data && <p role="status" className="pb-3 text-[13px] text-success-fg">{act.data.message}</p>}
      {dialog?.kind === "export" && <ActionDialog {...common} password="required" hint="Từ 8 ký tự. Cần mật khẩu này khi khôi phục." title="Lưu dữ liệu ra file" description="File được mã hoá, không chứa token." confirmLabel="Xuất file" onConfirm={(p) => act.mutate(async () => { downloadBackup((await exportData(p)).data); return { message: "Đã xuất dữ liệu ra file" }; })} />}
      {dialog?.kind === "import" && <ActionDialog {...common} destructive password="required" hint="Mật khẩu đã đặt lúc xuất file." title="Khôi phục từ file?" description={`Thay toàn bộ dữ liệu trên máy này bằng nội dung ${dialog.file.name}. Tự đồng bộ sẽ tắt để bạn xem lại.`} confirmLabel="Khôi phục" onConfirm={(p) => act.mutate(async () => importData(await dialog.file.text(), p))} />}
      {dialog?.kind === "local" && <ActionDialog {...common} destructive password="optional" hint="Bỏ trống để dùng mật khẩu đồng bộ. Chỉ nhập khi bản này được khoá bằng mật khẩu khác." title="Lấy lại bản sao lưu?" description={`Thay dữ liệu máy này bằng bản lúc ${fmtDate(dialog.backup.at)}. Tự đồng bộ sẽ tắt, không có gì bị đẩy lên repo.`} confirmLabel="Lấy lại" onConfirm={(p) => act.mutate(() => restoreBackup(dialog.backup.name, p))} />}
    </Card>
  );
}
