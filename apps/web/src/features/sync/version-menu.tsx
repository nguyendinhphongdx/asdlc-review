import type { SyncStatusDto, SyncVersionDto } from "@mrd/contracts";
import { Copy, Download, Eye, GitCompare, GitMerge, History, Undo2, Upload } from "lucide-react";
import { useRef } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type MenuAction = "view" | "push" | "pull" | "merge" | "discard" | "diff" | "restore" | "export" | "copy";

/** Menu của một điểm trên đồ thị, mở tại vị trí chuột. Chỉ hiện việc làm được ở điểm đó. `version` null: thay đổi chưa đẩy. */
export function VersionMenu({ at, version, s, onAction, onClose, returnFocus }: { at: { x: number; y: number; open: boolean } | null; version: SyncVersionDto | null; s: SyncStatusDto; onAction: (a: MenuAction) => void; onClose: () => void; returnFocus: () => void }) {
  // Làm việc đã chọn sau khi menu đóng hẳn và trả focus, để hộp thoại mở ra giữ được focus.
  const chosen = useRef<(() => void) | null>(null);
  const remoteNew = s.state === "behind" || s.state === "diverged";
  const newest = version !== null && version.id === s.versions[0]?.id;
  const item = (a: MenuAction, Icon: typeof Copy, label: string, props: { disabled?: boolean; variant?: "destructive" } = {}) => <DropdownMenuItem {...props} onSelect={() => { chosen.current = () => onAction(a); }}><Icon />{label}</DropdownMenuItem>;
  return (
    <DropdownMenu open={at?.open ?? false} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DropdownMenuTrigger asChild><span aria-hidden="true" tabIndex={-1} className="pointer-events-none fixed size-0" style={{ left: at?.x ?? 0, top: at?.y ?? 0 }} /></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56" onCloseAutoFocus={(e) => { e.preventDefault(); returnFocus(); const run = chosen.current; chosen.current = null; run?.(); }}>
        {item("view", Eye, "Xem chi tiết")}
        {!version ? (
          <>
            <DropdownMenuSeparator />
            {s.state === "diverged" ? item("merge", GitMerge, "Trộn với bản trên repo") : item("push", Upload, "Đẩy lên git")}
            {s.versions.length > 0 && item("discard", Undo2, "Bỏ thay đổi…", { variant: "destructive" })}
          </>
        ) : (
          <>
            {newest && remoteNew && (s.state === "behind" ? item("pull", Download, "Lấy về máy này") : item("merge", GitMerge, "Trộn với máy này"))}
            {version.restorable && (
              <>
                {item("diff", GitCompare, "So với máy này")}
                <DropdownMenuSeparator />
                {item("restore", History, remoteNew ? "Khôi phục (lấy hoặc trộn trước)" : "Khôi phục bản này…", { disabled: remoteNew })}
                {item("export", Download, "Xuất bản này ra file…")}
              </>
            )}
            <DropdownMenuSeparator />
            {item("copy", Copy, "Sao chép mã phiên bản")}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
