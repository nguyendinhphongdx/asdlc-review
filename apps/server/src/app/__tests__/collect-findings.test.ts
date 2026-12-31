import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { Finding, Rubric } from "@mrd/contracts";
import { createAnalysisModule } from "../../modules/analysis/index.js";
import { askWhenUnproven, collectAiFindings, groupTodos, mergeFindings, mergeRepeated, sameProblem } from "../workflows/collect-findings.js";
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
    const r = mergeRepeated([f("Cache giữ người đã bị thu hồi Seat", SEAT, 195), f("Cache còn người đã chuyển Seat", SEAT, 169), f("Lỗi mới liên khu vực", SEAT, 10)]);
    assert.deepEqual([r.findings.map((x) => x.title), r.repeated.length], [["Cache giữ người đã bị thu hồi Seat", "Lỗi mới liên khu vực"], 1]);
  });
  it("gộp thì giữ mức nặng hơn, và lỗi thay cho câu hỏi", () => {
    const a = f("Cache giữ người đã bị thu hồi Seat", SEAT, 195), b = f("Cache còn người đã chuyển Seat", SEAT, 169);
    assert.equal(mergeRepeated([{ ...a, severity: "minor" }, { ...b, severity: "blocker" }]).findings[0]!.severity, "blocker");
    assert.equal(mergeRepeated([a, { ...b, severity: "blocker", kind: "question" }]).findings[0]!.severity, "major", "câu hỏi không nâng mức");
    assert.deepEqual(mergeRepeated([{ ...a, kind: "question" }, b]).findings.map((x) => [x.title, x.kind]), [[b.title, "issue"]]);
  });
  it("tiêu đề khác nhau nhưng cùng dòng, cùng nội dung thì vẫn là trùng", () => {
    const C = "client.ts";
    const line = f("Đổi app sau khi nạp không cập nhật cấu hình", C, 28, { why: "Sau khi load() tạo Promise, gọi init() với app khác vẫn thay settings nhưng không làm mới loading. Lần load() tiếp theo trả Promise cũ và window.Client.load() vẫn nhận cấu hình app đầu tiên, nên dữ liệu và handler có thể gắn nhầm platform. Test hiện chỉ kiểm tra gọi lặp mà không đổi cấu hình." });
    const design = f("Thiết kế (packages/web-sdk/platform): init() vẫn ghi đè settings sau khi đã bắt đầu load(), nhưng loading giữ nguyên Promise với cấu hình…", C, 28, { why: "init() vẫn ghi đè settings sau khi đã bắt đầu load(), nhưng loading giữ nguyên Promise với cấu hình cũ. Khi một trang gọi lại init({ app }) rồi load() cho app khác, window.Client vẫn khởi tạo bằng app đầu tiên, làm sai dữ liệu và handler trên platform thứ hai; hãy khóa cấu hình sau lần load hoặc xác định rõ cách reset client." });
    assert.ok(sameProblem(line, design));
    assert.ok(!sameProblem(line, { ...design, lineStart: 60 }));
    const config = f("Lỗi cấu hình ngăn các module được nạp", C, 42, { why: "Khi /config.json trả lỗi, #config.load() reject và thoát khỏi Client.load() trước khi gọi module.load(). Người dùng không nhận được dữ liệu module nào, dù phần xử lý lỗi từng module phía dưới được thiết kế để cho phép các module khác tiếp tục." });
    const swallow = f("Module lỗi bị nuốt sau khi chỉ ghi cảnh báo", C, 45, { why: "Khi một module ném lỗi, catch chỉ gọi console.warn rồi load() vẫn resolve thành công. Ứng dụng gọi await client.load() không thể biết dữ liệu module nào thiếu để hiển thị trạng thái lỗi hoặc thử lại." });
    assert.ok(!sameProblem(config, swallow), "hai lỗi khác nhau ở sát nhau");
  });
});

describe("gom TODO/FIXME", () => {
  const todo = (file: string, line: number) => f("Còn TODO/FIXME trong code mới", file, line, { source: "static", ruleId: "COR-06", severity: "minor", why: "Chưa xong." });
  it("bỏ chỗ AI đã nêu, gom phần còn lại, giữ finding tĩnh khác", () => {
    const big = f("MR quá lớn", null, null, { source: "static" });
    const out = mergeFindings([big, todo("alerts.ts", 33), todo("people.ts", 8), todo("something.ts", 11), todo("type.ts", 55)], [f("Cảnh báo mẫu", "alerts.ts", 33), f("Chưa nạp dữ liệu", "people.ts", 7)], () => undefined);
    assert.deepEqual(out.map((x) => `${x.title}|${x.file}`), ["MR quá lớn|null", "Còn TODO/FIXME trong code mới|something.ts", "Cảnh báo mẫu|alerts.ts", "Chưa nạp dữ liệu|people.ts"]);
    assert.equal(out[1]!.why, "Chưa xong. Còn 1 chỗ khác: `type.ts:55`.");
  });
  it("một TODO thì giữ nguyên, lời khen không che TODO", () => {
    assert.deepEqual(groupTodos([todo("a.ts", 1)], [f("Tốt", "a.ts", 1, { kind: "praise" })]), [todo("a.ts", 1)]);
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
