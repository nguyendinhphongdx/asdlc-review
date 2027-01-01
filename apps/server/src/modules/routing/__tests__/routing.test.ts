import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RoutingPolicy } from "@mrd/contracts";
import type { RoutedFile, RoutingFacts } from "../domain/facts.js";
import { createRoutingModule } from "../index.js";

const policy: RoutingPolicy = { routine: { docs: true, tests: true, smallCode: true }, smallCode: { maxLines: 50, maxFiles: 5 }, sensitive: [] };
const file = (path: string, o: Partial<RoutedFile> = {}): RoutedFile => ({ path, oldPath: null, isNew: false, isDeleted: false, additions: 2, deletions: 1, lines: { added: ["a"], removed: ["b"] }, ...o });
const facts = (files: RoutedFile[], o: Partial<RoutingFacts> = {}): RoutingFacts => ({
  headSha: "h", fromFork: false, files, guidancePaths: new Set(), split: false, linkedAreas: [], behavior: "unchanged", findings: [], unreviewed: [], repoConfigError: null, ...o,
});
const route = (f: RoutingFacts, p: Partial<RoutingPolicy> = {}) => createRoutingModule().decide(f, { ...policy, ...p }, { id: "asdlc", version: "1" });
const codes = (paths: string[], o: Partial<RoutingFacts> = {}) => route(facts(paths.map((p) => file(p)), o)).reasons.map((r) => r.code);
const small = [file("src/tasks/list.ts"), file("src/tasks/list.test.ts")];

describe("routing: loại thay đổi", () => {
  it("nhận ba loại thường quy", () => {
    assert.deepEqual([route(facts([file("docs/usage.md"), file("docs/img/a.png", { lines: null })])).change, route(facts([file("docs/usage.md")])).lane], ["docs", "routine"]);
    assert.deepEqual([route(facts([file("src/a.test.ts"), file("README.md")])).change, route(facts([file("src/a.test.ts")])).lane], ["tests", "routine"]);
    assert.deepEqual([route(facts(small)).change, route(facts(small)).lane], ["small-code", "routine"]);
  });

  it("file trông giống tài liệu hoặc test nhưng không phải", () => {
    for (const p of ["requirements.txt", "CMakeLists.txt", "prompts/system.txt", "docs/build.js", "docs/page.mdx", "docs/logo.svg", "src/spec/engine.ts", "tests/conftest.py"])
      assert.equal(route(facts([file(p)])).lane, "human", p);
  });

  it("test bị làm yếu đi thì cần người", () => {
    const t = (o: Partial<RoutedFile>) => route(facts([file("src/a.test.ts", o)])).reasons.map((r) => r.code);
    assert.deepEqual(t({ lines: { added: ["expect(x).toBeTruthy();"], removed: ['  expect(x).toBe("INV-1");'] } }), ["test-weakened"]);
    assert.deepEqual(t({ lines: { added: ["it.skip('a', () => {});"], removed: [] } }), ["test-skipped"]);
    assert.deepEqual(t({ isDeleted: true }), ["test-removed"]);
    assert.deepEqual(t({ lines: { added: ["expect(y).toBe(2);"], removed: ["const unused = 1;"] } }), []);
  });

  it("code vượt giới hạn, thiếu test hoặc thêm file mới thì cần người, nêu đủ mọi lý do", () => {
    assert.deepEqual(codes(["src/a.ts"]), ["no-tests"]);
    assert.deepEqual(route(facts([file("src/a.ts", { additions: 60, isNew: true })])).reasons.map((r) => r.code), ["new-source", "too-many-lines", "no-tests"]);
    assert.deepEqual(codes(["a", "b", "c", "d", "e", "f"].map((n) => `src/${n}.ts`).concat("src/a.test.ts")), ["too-many-files"]);
    assert.deepEqual(codes(["Procfile"]), ["unknown-file"]);
    assert.deepEqual(route(facts([file("src/a.test.ts", { lines: null })])).reasons.map((r) => r.code), ["unreadable"]);
    assert.deepEqual(route(facts([])).lane, "human");
  });
});

describe("routing: vùng nhạy cảm", () => {
  it("nhận đúng vùng theo đường dẫn", () => {
    const area: Record<string, string> = {
      "AGENTS.md": "harness", "pkg/CLAUDE.md": "harness", ".claude/skills/x/SKILL.md": "harness", "tsconfig.json": "harness", "docs/architecture.md": "guidance", "docs/adr/0001.md": "guidance",
      ".github/workflows/ci.yml": "ci", "Dockerfile": "ci", "package.json": "deps", "requirements-dev.txt": "deps", "db/migrations/1.sql": "data", "src/order.schema.ts": "data",
      "src/orders/routes.ts": "api", "src/userController.ts": "api", "src/requireLogin.ts": "security", "src/auth/index.ts": "security", "src/authorize.ts": "security", "src/hashPassword.ts": "security", "src/pricing/a.ts": "money", "src/wallet.ts": "money",
    };
    for (const [p, code] of Object.entries(area)) assert.ok(codes([p]).includes(code), `${p} → ${codes([p])}`);
  });

  it("không vơ nhầm tên gần giống, tài liệu và test về vùng đó", () => {
    const sensitive = new Set(["security", "money", "api", "data"]);
    for (const p of ["src/author.ts", "src/authors/list.ts", "src/capital.ts", "src/display.ts", "docs/payment.md", "src/auth/login.test.ts"]) assert.deepEqual(codes([p]).filter((c) => sensitive.has(c)), [], p);
  });

  it("đổi tên ra khỏi vùng nhạy cảm vẫn là chạm vùng đó", () => {
    assert.ok(route(facts([file("src/misc.ts", { oldPath: "src/auth/check.ts" })])).reasons.some((r) => r.code === "security"));
  });

  it("tài liệu được dùng làm hướng dẫn cho AI và vùng khai báo thêm đều cần người", () => {
    assert.deepEqual(codes(["docs/usage.md"], { guidancePaths: new Set(["docs/usage.md"]) }), ["guidance"]);
    const r = route(facts([file("docs/legal/terms.md")]), { sensitive: [{ label: "điều khoản", paths: ["docs/legal/**"] }] });
    assert.deepEqual([r.lane, r.reasons[0]!.code, r.reasons[0]!.files], ["human", "custom", ["docs/legal/terms.md"]]);
  });
});

describe("routing: quyết định", () => {
  it("AI chỉ thêm được lý do cần người", () => {
    for (const behavior of ["changed", "unsure", null] as const) assert.deepEqual(route(facts(small, { behavior })).reasons.map((r) => r.code), ["behavior"]);
    assert.equal(route(facts([file("src/auth/a.ts"), file("src/auth/a.test.ts")], { behavior: "unchanged" })).lane, "human");
    assert.equal(route(facts([file("docs/usage.md")], { behavior: null })).lane, "routine", "tài liệu không cần AI xác nhận hành vi");
  });

  it("fork, MR phải chia khu vực, khu vực phụ thuộc nhau", () => {
    assert.deepEqual(route(facts(small, { fromFork: true, split: true, linkedAreas: ["a", "b"] })).reasons.map((r) => r.code), ["fork", "split", "cross-area"]);
  });

  it("loại chưa bật: cần người nhưng vẫn ghi nhận là đủ điều kiện", () => {
    const r = route(facts(small), { routine: { docs: true, tests: true, smallCode: false } });
    assert.deepEqual([r.lane, r.eligible, r.reasons.map((x) => x.code)], ["human", true, ["not-enabled"]]);
  });

  it("chưa đạt khi còn vấn đề hoặc câu hỏi từ major, file chưa xem, .asdlc.yml lỗi", () => {
    const f = (kind: "issue" | "question" | "praise", severity: "major" | "minor") => ({ kind, severity, title: "t", file: "a.ts" });
    assert.equal(route(facts(small, { findings: [f("issue", "minor"), f("praise", "major")] })).outcome, "pass");
    const r = route(facts(small, { findings: [f("issue", "major"), f("question", "major")], unreviewed: ["b.ts"], repoConfigError: "lỗi" }));
    assert.deepEqual([r.outcome, r.lane, r.blocking.map((x) => x.code)], ["changes_needed", "routine", ["finding", "open-question", "unreviewed", "repo-config"]]);
  });
});
