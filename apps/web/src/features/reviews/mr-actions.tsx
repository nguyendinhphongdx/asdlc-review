import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GitMergeConflict, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tip } from "@/kernel/tip";
import { cn } from "@/lib/utils";
import { ErrorBox } from "../../kernel/page.js";
import { closeMr, setMrFlag } from "./api.js";

export interface MrKey { repoId: string; iid: number }

const useRefreshMr = () => {
  const qc = useQueryClient();
  return () => { for (const key of ["inbox", "runs", "run", "merge-options"]) void qc.invalidateQueries({ queryKey: [key] }); };
};

export function useFlagMr() {
  const refresh = useRefreshMr();
  return useMutation({ mutationFn: (a: MrKey & { flagged: boolean }) => setMrFlag(a.repoId, a.iid, a.flagged), onSuccess: refresh });
}

/** Ngôi sao đánh dấu MR quan trọng; bấm để bật/tắt. */
export function FlagButton({ flagged, pending, onToggle }: { flagged: boolean; pending?: boolean; onToggle: () => void }) {
  const label = flagged ? "Bỏ đánh dấu quan trọng" : "Đánh dấu quan trọng";
  return (
    <Tip text={label}>
      <button type="button" aria-pressed={flagged} aria-label={label} disabled={pending} onClick={onToggle} className="inline-grid size-6 flex-none place-items-center rounded text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
        <Star className={cn("size-3.5", flagged && "fill-current text-warning-fg")} aria-hidden="true" />
      </button>
    </Tip>
  );
}

export function ConflictBadge() {
  return (
    <Tip text="Nhánh nguồn đang xung đột với nhánh đích nên chưa merge được. Tác giả cần cập nhật nhánh (rebase hoặc merge nhánh đích) rồi push lại.">
      <span tabIndex={0} className="inline-flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"><Badge variant="danger"><GitMergeConflict className="size-3" aria-hidden="true" />Xung đột</Badge></span>
    </Tip>
  );
}

/** Hỏi lại trước khi đóng MR; `target` null = đang đóng hộp. */
export function CloseMrDialog({ target, onClose, onDone }: { target: (MrKey & { title: string }) | null; onClose: () => void; onDone?: () => void }) {
  const refresh = useRefreshMr();
  const close = useMutation({ mutationFn: (t: MrKey) => closeMr(t.repoId, t.iid), onSuccess: () => { refresh(); onClose(); onDone?.(); } });
  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o && !close.isPending) { close.reset(); onClose(); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Đóng !{target?.iid} mà không merge?</DialogTitle>
          <DialogDescription>“{target?.title}” sẽ bị đóng ngay trên GitLab, mọi người đều thấy. Lần review đang chạy cho MR này cũng bị dừng. Cần thì mở lại được trên GitLab.</DialogDescription>
        </DialogHeader>
        {close.isError && <ErrorBox error={close.error} />}
        <DialogFooter>
          <Button variant="ghost" disabled={close.isPending} onClick={onClose}>Huỷ</Button>
          <Button variant="destructive" disabled={close.isPending} onClick={() => target && close.mutate(target)}>{close.isPending ? "Đang đóng…" : "Đóng MR"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
