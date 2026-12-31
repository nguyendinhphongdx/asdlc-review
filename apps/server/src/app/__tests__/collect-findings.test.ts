import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { Finding, Rubric } from "@mrd/contracts";
import { createAnalysisModule } from "../../modules/analysis/index.js";
import { askWhenUnproven, collectAiFindings, dropRepeated, sameProblem } from "../workflows/collect-findings.js";
import { verifyConcerns } from "../workflows/evidence.js";

const f = (title: string, file: string | null, lineStart: number | null, over: Partial<Finding> = {}): Finding => ({ source: "ai", category: "arch", severity: "major", kind: "issue", title, file, lineStart, why: "", confidence: 0.9, ...over });
const rubric = { language: "vi", categories: [{ id: "arch", name: "Kiến trúc & thiết kế", weight: 1, criteria: [] }] } as unknown as Rubric;
const anchor = createAnalysisModule().anchorEvidence;
const SEAT = "seat-allocation.service.ts", EXT = "SeatMembersExtension.tsx";

describe("gộp finding trùng giữa lượt khu vực và lượt tổng hợp (dữ liệu thật của một MR)", () => {
  it("nhận ra các cặp trùng", () => {
    for (const [a, b] of [
      [f("Cache giữ người đã bị thu hồi Seat", SEAT, 195), f("Cache còn người đã chuyển Seat", SEAT, 169)],
      [f("Seat hiện có bị ẩn khi mở chi tiết thành viên", EXT, 31), f("Seat hiện có bị ẩn ở chi tiết thành viên", EXT, 31)],
      [f("Ẩn Seat hiện có khi sản phẩm hết Plan active", EXT, 31), f("Seat hiện có bị ẩn khi Plan hết hiệu lực", EXT, 30)],
      [f("Retry bị từ chối sau khi Seat đã thu hồi", SEAT, 216), f("Retry bị từ chối sau khi Seat cũ đã thu hồi", SEAT, 230)],
      [f("Test retry không xác nhận server xử lý lặp idempotent", "t.ts", 94), f("Test retry không kiểm tra xử lý lặp", "t.ts", 82)],
      [f("Pre-Dev vẫn ghi trạng thái chờ review", "d.md", 5), f("Pre-Dev còn trạng thái chờ review", "d.md", 3)],
    ] as const) assert.ok(sameProblem(a, b), a.title);
  });
  it("không gộp lỗi khác nhau, khác file hoặc xa nhau", () => {
    const retry = f("Retry không replay được sau khi Seat bị thu hồi", SEAT, 223);
    assert.ok(!sameProblem(retry, f("Seat chờ hết hiệu lực vẫn chặn gán lại", SEAT, 220)));
    assert.ok(!sameProblem(retry, { ...retry, file: EXT }));
    assert.ok(!sameProblem(retry, { ...retry, lineStart: 20 }));
    assert.ok(!sameProblem(f("Lỗi chung của MR", null, null), f("Lỗi chung của MR", null, null)));
  });
  it("giữ bản của lượt khu vực", () => {
    const r = dropRepeated([f("Cache còn người đã chuyển Seat", SEAT, 169), f("Lỗi mới liên khu vực", SEAT, 10)], [f("Cache giữ người đã bị thu hồi Seat", SEAT, 195)]);
    assert.deepEqual([r.findings.map((x) => x.title), r.repeated.length], [["Lỗi mới liên khu vực"], 1]);
  });
});

describe("chỉ chấm điểm vấn đề có dẫn chứng", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cf-"));
  writeFileSync(path.join(dir, "seat.ts"), 'const label = "Gán Seat theo kho của Plan";\nexport const seats = loadSeats(plan);\n');
  const changed = new Set(["seat.ts", "gone.ts"]);

  it("mối quan tâm thiết kế: bỏ trích dẫn mojibake, giữ dẫn chứng thật, thiếu dẫn chứng thì không gắn file", async () => {
    const r = await verifyConcerns(dir, [
      { area: "a", severity: "major", text: "Chuỗi bị mojibake.", file: "seat.ts", evidence: 'const label = "GÃ¡n Seat theo kho cá»§a Plan";' },
      { area: "a", severity: "major", text: "Đặt sai lớp.", file: "seat.ts", evidence: "export const seats = loadSeats(plan);" },
      { area: null, severity: "major", text: "Chuỗi bị mojibake.", file: null, evidence: null },
      { area: null, severity: "minor", text: "Trích quá ngắn.", file: "seat.ts", evidence: "x = 1" },
      { area: null, severity: "minor", text: "File đã xoá.", file: "gone.ts", evidence: "export const gone = true;" },
    ], changed, anchor);
    assert.equal(r.dropped.length, 1);
    assert.deepEqual(r.concerns.map((c) => [c.text, c.file, c.line]), [["Đặt sai lớp.", "seat.ts", 2], ["Chuỗi bị mojibake.", undefined, undefined], ["Trích quá ngắn.", undefined, undefined], ["File đã xoá.", undefined, undefined]]);
  });

  it("ghép: có dẫn chứng thì là lỗi, không có thì thành câu hỏi còn nguyên nội dung", async () => {
    const logs: string[] = [];
    const r = await collectAiFindings({
      dir, changed, anchor, rubric, statics: [], emit: (_l, m) => void logs.push(m),
      byArea: [f("Lỗi có dẫn chứng", "seat.ts", 2, { evidence: "export const seats = loadSeats(plan);" })],
      main: [f("Chưa rõ cách phục hồi khi listener lỗi", "seat.ts", null, { why: "Không thấy xử lý lỗi." })],
      design: { verdict: "rework", summary: "", focus: [], splitSuggestion: "", concerns: [{ area: null, severity: "major", text: "Chuỗi bị mojibake." }] },
    });
    assert.deepEqual([r.byArea[0]!.kind, r.main[0]!.kind, r.design[0]!.kind], ["issue", "question", "question"]);
    assert.equal(r.main[0]!.question, "Chưa rõ cách phục hồi khi listener lỗi. Không thấy xử lý lỗi.");
    assert.equal(r.design[0]!.question, "Chuỗi bị mojibake.");
    assert.ok(logs.some((l) => l.startsWith("2 vấn đề không kèm dẫn chứng")));
    assert.equal(askWhenUnproven(f("Hỏi", null, null, { question: "Vì sao?" })).question, "Vì sao?");
  });
});
