import type { BehaviorChange, ChangeAreaDto, Finding, RoutingDto } from "@mrd/contracts";
import type { AnalysisApi } from "../../modules/analysis/index.js";
import type { Harness } from "../../modules/harness/index.js";
import type { RoutedFile, RoutingFacts } from "../../modules/routing/index.js";
import type { MrInfo } from "../../modules/scm/index.js";
import type { PreparedWorkspace } from "../../modules/workspace/index.js";

/** Ghép numstat (danh sách đầy đủ) với diff (nội dung). File không có trong diff giữ `lines: null` để module routing coi là chưa rõ. */
export function routedFiles(numstat: PreparedWorkspace["numstat"], diff: ReturnType<AnalysisApi["parseDiff"]>): RoutedFile[] {
  const byPath = new Map(diff.map((d) => [d.path, d]));
  return numstat.map((n) => {
    const d = byPath.get(n.file);
    return {
      path: n.file, oldPath: d?.oldPath ?? null, isNew: d?.isNew ?? false, isDeleted: d?.isDeleted ?? false, additions: n.additions, deletions: n.deletions,
      lines: d && !n.binary ? { added: d.added.map((l) => l.text), removed: d.removed } : null,
    };
  });
}

/** Review tăng dần chỉ đọc phần mới: cả MR giữ nguyên hành vi khi phần cũ và phần mới đều giữ nguyên. */
export function combineBehavior(now: BehaviorChange | null, previous: BehaviorChange | null): BehaviorChange | null {
  if (now === "changed" || previous === "changed") return "changed";
  return now === "unchanged" && previous === "unchanged" ? "unchanged" : now === null ? null : "unsure";
}

/** File mà AI đọc như hướng dẫn: file chỉ dẫn, agent, skill, và tài liệu được chúng dẫn tới. */
const guidancePaths = (h: Harness) => new Set([
  ...h.discovered.filter((d) => d.kind !== "docs" && d.kind !== "config").map((d) => d.path),
  ...h.load.filter((l) => l.via).map((l) => l.path),
]);

export function routingFacts(i: {
  mr: MrInfo; numstat: PreparedWorkspace["numstat"]; diff: ReturnType<AnalysisApi["parseDiff"]>; harness: Harness; split: boolean; areas: ChangeAreaDto[];
  behavior: BehaviorChange | null; /** Có khi review tăng dần. */ previous: RoutingDto | null | undefined; findings: Finding[]; unreviewed: string[]; repoConfigError: string | undefined;
}): RoutingFacts {
  const label = new Map(i.areas.map((a) => [a.id, a.label]));
  const linked = i.areas.filter((a) => a.dependsOn.length || i.areas.some((b) => b.dependsOn.includes(a.id)));
  return {
    headSha: i.mr.headSha, fromFork: i.mr.fromFork !== false, // không rõ nguồn thì coi như fork
    files: routedFiles(i.numstat, i.diff), guidancePaths: guidancePaths(i.harness), split: i.split,
    linkedAreas: linked.map((a) => label.get(a.id)!), behavior: i.previous === undefined ? i.behavior : combineBehavior(i.behavior, i.previous?.behavior ?? null),
    findings: i.findings, unreviewed: i.unreviewed, repoConfigError: i.repoConfigError ?? null,
  };
}
