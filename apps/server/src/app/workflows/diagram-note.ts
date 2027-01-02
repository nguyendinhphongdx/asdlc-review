import { viewFor, type MrKind, type OverviewSpec } from "@mrd/contracts";

/** Dòng nhật ký giải thích vì sao lượt review có hay không có sơ đồ. `raw`: số khối AI trả, `kept`: số khối còn lại sau khi làm sạch. */
export function diagramNote(kind: MrKind, views: OverviewSpec["views"], raw: number, kept: number): { level: "info" | "warn"; message: string } {
  const want = viewFor(kind, views);
  if (!want.required.length && !want.optional.length) return { level: "info", message: `Sơ đồ: loại ${kind} không cần vẽ sơ đồ` };
  const why = kept ? "" : raw ? " (bị loại: sai loại, rỗng hoặc trùng tiêu đề)" : ` (AI không trả khối nào; cần: ${(want.required.length ? want.required : want.optional).join(", ")})`;
  return { level: kept ? "info" : "warn", message: `Sơ đồ: AI trả ${raw} khối, giữ ${kept}${why}` };
}
