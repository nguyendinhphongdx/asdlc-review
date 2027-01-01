import type { RoutingChange, RoutingPolicy, RoutingReasonDto } from "@mrd/contracts";
import type { RoutedFile } from "./facts.js";
import { fileKind } from "./files.js";

const ASSERTION = /\b(expect|assert\w*|should|verify|require)\b|\b(it|test|describe|context)\s*[.(]|\bdef test_|\bfunc Test|@Test\b/;
const SKIPPED = /\.(skip|only|todo)\b|\b(xit|xdescribe|xtest|fit|fdescribe)\s*\(|@(Ignore|Disabled)\b|pytest\.mark\.(skip|xfail)|\bt\.Skip/;

const reason = (code: string, text: string, files: RoutedFile[]): RoutingReasonDto[] => (files.length ? [{ code, text, files: files.map((f) => f.path) }] : []);

export interface ChangeResult { change: RoutingChange; /** Vì sao không thuộc loại thường quy nào; rỗng khi `change` khác "other". */ reasons: RoutingReasonDto[] }

/** Test bị làm yếu đi: file test bị xoá, dòng khẳng định bị xoá hoặc sửa, test bị bỏ qua. */
function weakenedTests(tests: RoutedFile[]): RoutingReasonDto[] {
  return [
    ...reason("test-removed", "Xoá file test", tests.filter((f) => f.isDeleted)),
    ...reason("test-weakened", "Sửa hoặc xoá phần kiểm tra của test đang có", tests.filter((f) => !f.isDeleted && f.lines?.removed.some((l) => ASSERTION.test(l)))),
    ...reason("test-skipped", "Test bị bỏ qua hoặc chạy riêng lẻ", tests.filter((f) => f.lines?.added.some((l) => SKIPPED.test(l)))),
  ];
}

/** Loại thay đổi theo danh sách file và diff. Tiêu đề, mô tả MR không được tính: tác giả viết được tuỳ ý. */
export function classifyChange(files: readonly RoutedFile[], limits: RoutingPolicy["smallCode"]): ChangeResult {
  if (!files.length) return { change: "other", reasons: [{ code: "empty", text: "Không đọc được file thay đổi", files: [] }] };
  const of = (kind: ReturnType<typeof fileKind>) => files.filter((f) => fileKind(f.path) === kind);
  const tests = of("test"), source = of("source"), unknown = of("unknown");
  const unsafe = [
    ...reason("unknown-file", "Có file không thuộc loại tự xử lý được", unknown),
    ...reason("unreadable", "Không đọc được nội dung thay đổi", [...tests, ...source].filter((f) => !f.lines)),
    ...weakenedTests(tests),
  ];
  if (unsafe.length) return { change: "other", reasons: unsafe };
  if (!source.length) return { change: tests.length ? "tests" : "docs", reasons: [] };

  const lines = source.reduce((n, f) => n + f.additions + f.deletions, 0);
  const reasons = [
    ...reason("new-source", "Thêm, xoá hoặc đổi tên file mã nguồn", source.filter((f) => f.isNew || f.isDeleted || f.oldPath)),
    ...(source.length > limits.maxFiles ? reason("too-many-files", `Sửa ${source.length} file mã nguồn (tối đa ${limits.maxFiles})`, source) : []),
    ...(lines > limits.maxLines ? reason("too-many-lines", `Sửa ${lines} dòng mã nguồn (tối đa ${limits.maxLines})`, source) : []),
    ...(tests.length ? [] : reason("no-tests", "Sửa mã nguồn mà không có test đi kèm", source)),
  ];
  return reasons.length ? { change: "other", reasons } : { change: "small-code", reasons };
}
