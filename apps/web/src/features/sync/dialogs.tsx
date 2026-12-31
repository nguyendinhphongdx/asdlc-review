import type { SyncVersionDto } from "@mrd/contracts";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmtDate } from "../../kernel/format.js";
import { Field, Modal } from "../../kernel/modal.js";
import { ErrorBox, Loading } from "../../kernel/page.js";
import { diffVersion } from "./api.js";

/** Hộp xác nhận một việc, có thể kèm ô mật khẩu. `onClose` phải ổn định giữa các lần render (Modal đặt lại focus khi nó đổi). */
export function ActionDialog({ title, description, confirmLabel, destructive, password, hint, pending, error, onConfirm, onClose }: {
  title: string; description: string; confirmLabel: string; destructive?: boolean; password?: "required" | "optional"; hint?: string; pending: boolean; error: unknown; onConfirm: (password: string) => void; onClose: () => void;
}) {
  const id = useId();
  const [value, setValue] = useState("");
  const blocked = pending || (password === "required" && value.length < 8);
  return (
    <Modal title={title} description={description} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (!blocked) onConfirm(value); }}>
        {password && <Field label={password === "optional" ? "Mật khẩu (không bắt buộc)" : "Mật khẩu file"} hint={hint} htmlFor={id}><Input id={id} type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} /></Field>}
        {error ? <ErrorBox error={error} /> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>Huỷ</Button>
          <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={blocked}>{pending ? "Đang làm…" : confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}

const KIND = { onlyMine: "Chỉ có ở máy này", onlyVersion: "Chỉ có ở bản này", changed: "Khác nhau" } as const;

/** So một phiên bản với dữ liệu đang có trên máy này. */
export function DiffDialog({ version, onClose }: { version: SyncVersionDto; onClose: () => void }) {
  const q = useQuery({ queryKey: ["sync-diff", version.id], queryFn: () => diffVersion(version.id), staleTime: 0, gcTime: 0, retry: false });
  return (
    <Modal wide title="So với máy này" description={`${version.summary[0] ?? "Thay đổi"} · ${version.machine.name}, ${fmtDate(version.at)}`} onClose={onClose}>
      {q.isPending ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : !q.data.groups.length ? <p className="text-sm text-muted-foreground">Bản này giống hệt dữ liệu trên máy.</p> : q.data.groups.map((g) => {
        const total = g.onlyMine + g.onlyVersion + g.changed;
        return (
          <section key={g.label}>
            <h3 className="text-[13px] font-semibold first-letter:uppercase">{g.label} <span className="font-normal text-muted-foreground">({total})</span></h3>
            <ul className="mt-1 divide-y text-[13px]">
              {g.items.map((x, i) => (
                <li key={i} className="py-1.5">
                  <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words">{x.title}</span><span className="flex-none text-xs text-muted-foreground">{KIND[x.kind]}</span></div>
                  {x.fields.map((f) => (
                    <div key={f.name} className="mt-1 grid gap-x-3 text-xs sm:grid-cols-[120px_1fr_1fr]">
                      <span className="truncate font-mono text-muted-foreground" title={f.name}>{f.name}</span>
                      <span className="break-words"><span className="text-muted-foreground">Bản này: </span>{f.version || "(trống)"}</span>
                      <span className="break-words"><span className="text-muted-foreground">Máy này: </span>{f.mine || "(trống)"}</span>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
            {total > g.items.length && <p className="mt-1 text-xs text-muted-foreground">Còn {total - g.items.length} mục nữa không hiện hết.</p>}
          </section>
        );
      })}
    </Modal>
  );
}
