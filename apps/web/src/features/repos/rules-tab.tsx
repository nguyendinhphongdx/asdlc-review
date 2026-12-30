import type { RepoDto } from "@mrd/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Empty, ErrorBox, Loading } from "../../kernel/page.js";
import { listRules, setRule } from "./api.js";

/** Luật viết sẵn trong repo mà review kiểm từng điều; người dùng tắt được điều rút sai hoặc không muốn kiểm. */
export function RulesTab({ repo }: { repo: RepoDto }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["repo-rules", repo.id], queryFn: () => listRules(repo.id) });
  const toggle = useMutation({ mutationFn: (a: { key: string; enabled: boolean }) => setRule(repo.id, a.key, a.enabled), onSuccess: () => void qc.invalidateQueries({ queryKey: ["repo-rules", repo.id] }) });
  if (q.isPending) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const files = q.data ?? [];
  const all = files.flatMap((f) => f.rules);
  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-2 p-5">
        <h3 className="text-[15px] font-semibold">Luật của repo {all.length > 0 && <span className="font-normal text-muted-foreground">({all.filter((r) => r.enabled).length}/{all.length} đang kiểm)</span>}</h3>
        <p className="text-[13px] text-muted-foreground">AI rút từ AGENTS.md, CLAUDE.md và tài liệu được dẫn tới trên nhánh đích. File đổi thì rút lại. Mỗi lượt review chỉ kiểm những luật khớp với file MR thay đổi; bỏ tick điều rút sai hoặc không muốn kiểm.</p>
        {toggle.error && <ErrorBox error={toggle.error} />}
      </Card>
      {!files.length && <Card className="p-5"><Empty>Chưa có luật nào. Danh sách được lập ở lượt review đầu tiên của repo.</Empty></Card>}
      {files.map((f) => (
        <Card key={f.path} className="gap-1 p-5">
          <h4 className="break-all font-mono text-xs font-semibold">{f.path}</h4>
          <ul>
            {f.rules.map((r) => (
              <li key={r.key} className="border-t py-2 first:border-0">
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" className="mt-1 size-4 accent-primary" checked={r.enabled} disabled={toggle.isPending} onChange={(e) => toggle.mutate({ key: r.key, enabled: e.target.checked })} />
                  <span className={cn("min-w-0 flex-1 text-[13.5px]", !r.enabled && "text-muted-foreground line-through")}>
                    {r.text}
                    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Badge variant={r.level === "must" ? "warning" : "secondary"}>{r.level === "must" ? "Bắt buộc" : "Nên"}</Badge>
                      {r.scope.map((s) => <span key={s} className="rounded bg-muted px-1.5 font-mono">{s}</span>)}
                      {r.line && <span>dòng {r.line}</span>}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
