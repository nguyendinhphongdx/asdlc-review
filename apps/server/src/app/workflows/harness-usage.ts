import type { HarnessLoadDto } from "@mrd/contracts";
import type { Harness } from "../../modules/harness/index.js";
import { inlinedHarness, type ReviewHarnessFile } from "../../modules/reviewer/index.js";

/** Dòng nhật ký của một lần AI mở file: Claude ghi "Đọc <file>", Codex ghi "Chạy: <lệnh>"; có thể kèm nhãn lượt "[…]". */
const OPEN = /^(?:\[[^\]]*\] )*(?:Đọc|Chạy:) (.+)$/s;

/**
 * File harness AI đã thật sự mở, suy từ nhật ký công cụ (không tin lời AI tự khai).
 * So đúng cả đường dẫn để `README.md` không khớp nhầm `docs/README.md`.
 */
export function openedFiles(messages: string[], paths: string[], dir: string): Set<string> {
  const known = new Set(paths);
  const opened = new Set<string>();
  for (const msg of messages) {
    const rest = OPEN.exec(msg)?.[1];
    if (!rest) continue;
    for (const token of [rest, ...rest.split(/[\s'"`;|&()<>]+/)]) {
      const p = token.replace(`${dir}/`, "").replace(/^(\/private)?/, "").replace(`${dir}/`, "").replace(/^\.\//, "");
      if (known.has(p)) opened.add(p);
    }
  }
  return opened;
}

export function harnessSummary(harness: Harness, agentic: boolean, files: ReviewHarnessFile[] = harness.files): string {
  const inline = inlinedHarness(files, agentic);
  const chars = inline.reduce((s, f) => s + f.content.length, 0).toLocaleString("en-US");
  const rest = harness.discovered.length - inline.length;
  return `Tìm thấy ${harness.discovered.length} file harness; đưa ${inline.length} file (${chars} ký tự) vào prompt${rest > 0 ? (agentic ? `, ${rest} file còn lại chỉ liệt kê đường dẫn để AI tự mở khi cần` : `, ${rest} file không đưa được`) : ""}`;
}

/** Báo cáo từng file: đã vào prompt, chỉ được liệt kê, AI có mở không, AI có tự khai không. */
export function harnessReportFor(i: { harness: Harness; files?: ReviewHarnessFile[]; agentic: boolean; messages: string[]; dir: string; cited: string[] }): HarnessLoadDto {
  const inline = new Map(inlinedHarness(i.files ?? i.harness.files, i.agentic).map((f) => [f.path, f.content.length]));
  const opened = openedFiles(i.messages, i.harness.load.map((h) => h.path), i.dir);
  const cited = new Set(i.cited);
  return {
    items: i.harness.load.map((h) => ({
      path: h.path, kind: h.kind, size: h.size, chars: h.chars, loaded: h.loaded, truncated: h.truncated, reason: h.reason, via: h.via, cited: cited.has(h.path),
      sent: inline.has(h.path) ? "inline" as const : i.agentic ? "listed" as const : "none" as const,
      ...(i.agentic ? { opened: opened.has(h.path) } : {}),
    })),
    totalRepoFiles: i.harness.totalFiles,
    loadedChars: i.harness.files.reduce((s, f) => s + f.content.length, 0),
    promptChars: [...inline.values()].reduce((s, n) => s + n, 0),
  };
}
