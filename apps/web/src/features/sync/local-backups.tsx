import type { SyncBackupDto } from "@mrd/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { InlineConfirm } from "../../kernel/confirm.js";
import { ErrorBox } from "../../kernel/page.js";
import { getBackups, restoreBackup } from "./api.js";

const REASON: Record<SyncBackupDto["reason"], string> = { pull: "Trước khi lấy bản mới", merge: "Trước khi trộn", restore: "Trước khi khôi phục phiên bản", discard: "Trước khi bỏ thay đổi", import: "Trước khi khôi phục từ file", backup: "Trước khi lấy lại bản sao lưu" };
const when = (iso: string) => new Date(iso).toLocaleString("vi-VN");

/** Các bản app tự sao lưu trên máy này. `password`: chỉ cần khi bản được mã hoá bằng mật khẩu khác mật khẩu đồng bộ. */
export function LocalBackups({ password }: { password: string }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<SyncBackupDto | null>(null);
  const q = useQuery({ queryKey: ["sync-backups"], queryFn: getBackups });
  const load = useMutation({ mutationFn: (name: string) => restoreBackup(name, password), onSuccess: () => void qc.invalidateQueries(), onSettled: () => setPicked(null) });
  if (!q.data?.length) return null;
  return (
    <div className="border-t pt-3">
      <h4 className="mb-1 text-[13px] font-medium">Bản tự sao lưu trên máy này</h4>
      <ul className="max-h-52 divide-y overflow-y-auto text-[13px]">
        {q.data.map((x) => (
          <li key={x.name} className="flex items-center justify-between gap-3 py-1.5">
            <span className="min-w-0 truncate">{REASON[x.reason]} <span className="text-muted-foreground">· {when(x.at)}</span></span>
            <Button size="sm" variant="ghost" disabled={load.isPending} onClick={() => setPicked(x)}>Lấy lại</Button>
          </li>
        ))}
      </ul>
      {picked && <div className="mt-2"><InlineConfirm message={`Thay dữ liệu máy này bằng bản sao lưu lúc ${when(picked.at)}? Tự đồng bộ sẽ tắt, không có gì bị đẩy lên repo.`} confirmLabel="Lấy lại" pending={load.isPending} onConfirm={() => load.mutate(picked.name)} onCancel={() => setPicked(null)} /></div>}
      {load.data && <p role="status" className="mt-2 text-[13px] text-success-fg">{load.data.message}</p>}
      {load.error && <ErrorBox error={load.error} />}
    </div>
  );
}
