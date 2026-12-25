import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import { checkMrDescription } from "../workflows/mr-description.js";

const spec = parse(readFileSync(new URL("../../../../../frameworks/asdlc/framework.yaml", import.meta.url), "utf8")).mrDescription;
const found = (description: string, s = spec) => Object.fromEntries(checkMrDescription({ title: "x", description }, s).docs.map((d) => [d.kind, d.found]));

test("chỉ nhắc tên công cụ thì không tính là đã đính kèm tài liệu", () => {
  const r = found("- Post-Dev Doc: Chưa có trang Confluence. Dùng linear search.\n- Spec: chưa viết trên Notion");
  assert.deepEqual(r, { Ticket: false, "Spec / PRD": false });
});

test("link thật, đường dẫn spec trong repo và mã ticket được tính", () => {
  for (const link of ["https://acme.atlassian.net/wiki/spaces/A/pages/1", "https://confluence.acme.vn/display/A", "acme.atlassian.net/wiki/x/abc", "[spec](https://www.notion.so/abc)", "https://docs.google.com/document/d/1", "xem `docs/specs/hitl.md`"])
    assert.equal(found(link)["Spec / PRD"], true, link);
  assert.equal(found("Ticket: CAP-1415").Ticket, true);
  assert.equal(found("https://linear.app/acme/issue/x").Ticket, true);
});

test("framework tự tạo còn giữ mẫu cũ cũng được nâng lên", () => {
  const old = { penalty: 0, docs: [{ kind: "Spec / PRD", required: true, hint: "", pattern: String.raw`(confluence|notion\.so|docs\.google)[^\s]*|docs/specs?/\S+` }] };
  assert.equal(found("Chưa có trang Confluence.", old)["Spec / PRD"], false);
});
