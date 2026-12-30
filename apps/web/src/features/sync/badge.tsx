import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { getSync } from "./api.js";
import { STATE } from "./state.js";

/** Huy hiệu trên thanh đầu trang: chỉ hiện khi đã kết nối đồng bộ. */
export function SyncBadge() {
  const q = useQuery({ queryKey: ["sync"], queryFn: () => getSync(), refetchInterval: 60_000 });
  if (!q.data || q.data.state === "off") return null;
  const s = STATE[q.data.state];
  return (
    <Link to="/sync" title={s.hint} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Badge variant={s.variant} className="gap-1"><RefreshCw className="size-3" aria-hidden="true" />{s.label}</Badge>
    </Link>
  );
}
