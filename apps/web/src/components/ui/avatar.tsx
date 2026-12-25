import { useState } from "react";
import { cn } from "@/lib/utils";

export function initials(name: string) {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1]![0]! : parts[0]?.[1] ?? "")).toUpperCase();
}
/** Ảnh đại diện; không có hoặc tải lỗi (GitLab nội bộ cần đăng nhập…) thì hiện chữ cái đầu. */
export function Avatar({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const base = cn("inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground", className);
  return src && broken !== src
    ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(src)} className={cn(base, "object-cover")} />
    : <span aria-hidden="true" className={base}>{initials(name)}</span>;
}
