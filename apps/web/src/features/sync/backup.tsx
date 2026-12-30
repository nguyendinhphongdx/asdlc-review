import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { InlineConfirm } from "../../kernel/confirm.js";
import { ErrorBox } from "../../kernel/page.js";
import { exportData, importData } from "./api.js";
import { LocalBackups } from "./local-backups.js";

/** Sao lưu ra file và khôi phục từ file, không cần repo. */
export function Backup() {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: () => exportData(password),
    onSuccess: ({ data }) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([data]));
      a.download = `asdlc-review-${new Date().toISOString().slice(0, 10)}.bak`;
      a.click();
      URL.revokeObjectURL(a.href);
    },
  });
  const load = useMutation({ mutationFn: async () => importData(await file!.text(), password), onSuccess: () => { setFile(null); void qc.invalidateQueries(); }, onError: () => setFile(null) });
  const error = save.error ?? load.error;
  return (
    <Card className="gap-3 p-5">
      <div><h3 className="text-[15px] font-semibold">Sao lưu ra file</h3><p className="text-[13px] text-muted-foreground">Một file mã hoá chứa toàn bộ dữ liệu (không gồm token). Khôi phục sẽ thay dữ liệu hiện tại; bản cũ được giữ lại trên máy.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Mật khẩu file sao lưu" type="password" autoComplete="off" placeholder="Mật khẩu file (từ 8 ký tự)" className="w-60" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button variant="outline" disabled={password.length < 8 || save.isPending} onClick={() => save.mutate()}>Tải file sao lưu</Button>
        <Button variant="outline" disabled={password.length < 8 || load.isPending} onClick={() => input.current?.click()}>Khôi phục từ file…</Button>
        <input ref={input} type="file" accept=".bak" className="hidden" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      </div>
      {file && <InlineConfirm message={`Thay toàn bộ dữ liệu trên máy này bằng nội dung file ${file.name}?`} confirmLabel="Khôi phục" pending={load.isPending} onConfirm={() => load.mutate()} onCancel={() => setFile(null)} />}
      {load.data && <p role="status" className="text-[13px] text-success-fg">{load.data.message}</p>}
      {error && <ErrorBox error={error} />}
      <LocalBackups password={password} />
    </Card>
  );
}
