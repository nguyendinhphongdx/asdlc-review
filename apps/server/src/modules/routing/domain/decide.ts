import { SEVERITY_RANK, type RoutingDto, type RoutingPolicy, type RoutingReasonDto } from "@mrd/contracts";
import { classifyChange } from "./change.js";
import type { RoutingFacts } from "./facts.js";
import { sensitiveAreas } from "./sensitive.js";

const BEHAVIOR_TEXT = { changed: "AI thấy hành vi của chương trình thay đổi", unsure: "AI không chắc hành vi có giữ nguyên không", none: "AI không xác nhận hành vi giữ nguyên" } as const;
const SWITCH = { docs: "docs", tests: "tests", "small-code": "smallCode" } as const;
const SWITCH_LABEL = { docs: "tài liệu", tests: "test", "small-code": "code nhỏ" } as const;

/** Vì sao lượt review này chưa đạt. Điểm số không tham gia: cùng nội dung điểm vẫn dao động giữa các lần chạy. */
function blockingReasons(f: RoutingFacts): RoutingReasonDto[] {
  const heavy = f.findings.filter((x) => x.kind !== "praise" && SEVERITY_RANK[x.severity] >= SEVERITY_RANK.major);
  return [
    ...heavy.map((x) => ({ code: x.kind === "question" ? "open-question" : "finding", text: x.title, files: x.file ? [x.file] : [] })),
    ...(f.unreviewed.length ? [{ code: "unreviewed", text: `Còn ${f.unreviewed.length} file chưa được review`, files: f.unreviewed }] : []),
    ...(f.repoConfigError ? [{ code: "repo-config", text: "`.asdlc.yml` có lỗi nên luật của repo chưa được áp đủ", files: [] }] : []),
  ];
}

/**
 * Quyết định luồng. Mặc định là cần người; mỗi điều kiện không thoả thêm một lý do.
 * Kết quả của AI (`behavior`, finding) chỉ có thể thêm lý do cần người, không bớt được lý do nào.
 */
export function decide(f: RoutingFacts, policy: RoutingPolicy, framework: { id: string; version: string }): RoutingDto {
  const { change, reasons: changeReasons } = classifyChange(f.files, policy.smallCode);
  const hasCode = change === "small-code" || change === "other";
  const reasons: RoutingReasonDto[] = [
    ...sensitiveAreas(f.files, f.guidancePaths, policy.sensitive),
    ...changeReasons,
    ...(f.fromFork ? [{ code: "fork", text: "MR đến từ repo fork hoặc không rõ nguồn", files: [] }] : []),
    ...(f.split ? [{ code: "split", text: "MR lớn, phải chia khu vực để review", files: [] }] : []),
    ...(hasCode && f.linkedAreas.length ? [{ code: "cross-area", text: `Đổi nhiều khu vực phụ thuộc nhau: ${f.linkedAreas.join(", ")}`, files: [] }] : []),
    ...(change === "small-code" && f.behavior !== "unchanged" ? [{ code: "behavior", text: BEHAVIOR_TEXT[f.behavior ?? "none"], files: [] }] : []),
  ];
  const eligible = reasons.length === 0;
  if (change !== "other" && !policy.routine[SWITCH[change]]) reasons.push({ code: "not-enabled", text: `Framework chưa bật tự xử lý cho ${SWITCH_LABEL[change]}`, files: [] });
  const blocking = blockingReasons(f);
  return {
    lane: reasons.length ? "human" : "routine", change, eligible, reasons, outcome: blocking.length ? "changes_needed" : "pass", blocking,
    behavior: f.behavior, policy: { framework: framework.id, version: framework.version }, headSha: f.headSha,
  };
}
