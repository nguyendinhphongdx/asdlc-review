import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "../kernel/http.js";
import { login, onSignedOut, openSession } from "../kernel/session.js";

const KEY = ["session"];

/** Chỉ hiện app khi đã có phiên; phiên hết hạn giữa chừng thì quay lại màn hình nhập mã. */
export function SessionGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: openSession, staleTime: Infinity });
  useEffect(() => onSignedOut(() => qc.setQueryData(KEY, false)), [qc]);
  if (q.data) return children;
  if (q.isPending) return null;
  return <LoginPage unreachable={q.isError} onRetry={() => void q.refetch()} onDone={() => { qc.clear(); qc.setQueryData(KEY, true); }} />;
}

function LoginPage({ unreachable, onRetry, onDone }: { unreachable: boolean; onRetry: () => void; onDone: () => void }) {
  const [token, setToken] = useState("");
  const m = useMutation({ mutationFn: () => login(token.trim()), onSuccess: onDone });
  const submit = (e: FormEvent) => { e.preventDefault(); if (token.trim()) m.mutate(); };
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="flex w-full max-w-sm flex-col gap-5">
        <div className="flex items-center gap-2.5"><img src="/favicon.svg" alt="" className="size-8" /><h1 className="text-lg font-semibold">ASDLC Review</h1></div>
        {unreachable ? (
          <div className="flex flex-col items-start gap-3 text-sm"><p>Không kết nối được tới server.</p><Button onClick={onRetry}>Thử lại</Button></div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">Mở link đăng nhập mà server in ra khi khởi động, hoặc dán mã truy cập (file <code className="font-mono text-xs">api.token</code> trong thư mục dữ liệu).</p>
            <label className="flex flex-col gap-1.5 text-sm font-medium">Mã truy cập
              <Input type="password" autoComplete="current-password" autoFocus value={token} onChange={(e) => setToken(e.target.value)} aria-invalid={m.isError} />
            </label>
            {m.isError && <p role="alert" className="text-sm text-danger-fg">{m.error instanceof ApiError && m.error.status === 401 ? "Mã truy cập không đúng." : m.error?.message}</p>}
            <Button type="submit" disabled={!token.trim() || m.isPending}>Đăng nhập</Button>
          </form>
        )}
      </div>
    </main>
  );
}
