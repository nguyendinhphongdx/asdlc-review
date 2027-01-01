import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import { ModuleError } from "../../../kernel/errors.js";
import { CaseFileSchema, type CaseFile, type GoldenCase, type GoldenDataset, type Label } from "../domain/case.js";

const fail = (id: string, message: string) => new ModuleError("evaluation", "invalid_input", `Case "${id}": ${message}`);

async function filesIn(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/")).sort();
}

/** File của nhánh MR sau khi áp `change/`: bản trong `change/` đè bản trong `base/`. */
function headFile(caseDir: string, deleted: readonly string[], file: string): string | null {
  if (deleted.includes(file)) return null;
  return ["change", "base"].map((d) => path.join(caseDir, d, file)).find((p) => existsSync(p)) ?? null;
}

async function locate<L extends Label>(id: string, caseDir: string, raw: CaseFile, label: L): Promise<L> {
  if (raw.git) {
    if (label.anchor) throw fail(id, `nhãn "${label.id}" dùng anchor, nhưng case lấy từ git phải dùng line`);
    return label;
  }
  if (label.line) throw fail(id, `nhãn "${label.id}" phải dùng anchor thay cho line`);
  const paths = label.files.map((f) => headFile(caseDir, raw.deleted, f));
  const missing = label.files.find((_, i) => !paths[i]);
  if (missing) throw fail(id, `nhãn "${label.id}" trỏ tới file không có ở nhánh MR: ${missing}`);
  if (!label.anchor) return label;
  const rows = (await readFile(paths[0]!, "utf8")).split("\n");
  const at = rows.flatMap((t, i) => (t.includes(label.anchor!) ? [i + 1] : []));
  if (at.length !== 1) throw fail(id, `anchor của nhãn "${label.id}" khớp ${at.length} dòng trong ${label.files[0]}, cần đúng một`);
  return { ...label, line: at[0] };
}

async function loadCase(root: string, id: string): Promise<GoldenCase> {
  const dir = path.join(root, id);
  const parsed = CaseFileSchema.safeParse(parse(await readFile(path.join(dir, "case.yaml"), "utf8")));
  if (!parsed.success) throw fail(id, parsed.error.issues.map((i) => `${i.path.join(".") || "(gốc)"}: ${i.message}`).join("; "));
  const { git, deleted, ...rest } = parsed.data;
  const baseDir = path.join(dir, "base"), changeDir = path.join(dir, "change");
  if (git) {
    if (existsSync(baseDir) || existsSync(changeDir)) throw fail(id, "case lấy từ git không được kèm base/ hoặc change/");
  } else {
    if (!existsSync(baseDir)) throw fail(id, "thiếu thư mục base/ (hoặc mục git)");
    if (!existsSync(changeDir) && !deleted.length) throw fail(id, "MR rỗng: thiếu change/ và deleted");
    const gone = deleted.find((f) => !existsSync(path.join(baseDir, f)));
    if (gone) throw fail(id, `deleted trỏ tới file không có trong base/: ${gone}`);
  }
  const locateAll = <L extends Label>(labels: L[]) => Promise.all(labels.map((l) => locate(id, dir, parsed.data, l)));
  return {
    ...rest, id,
    expected: await locateAll(rest.expected), acceptable: await locateAll(rest.acceptable), traps: await locateAll(rest.traps),
    source: git ? { type: "git", ...git } : { type: "files", baseDir, changeDir, deleted },
  };
}

/** Nạp và kiểm mọi case trong thư mục; `only` lọc theo id. Case sai thì dừng hẳn, không đo bằng nhãn hỏng. */
export async function loadDataset(root: string, only: readonly string[] = []): Promise<GoldenDataset> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => { throw new ModuleError("evaluation", "not_found", `Không có thư mục golden set: ${root}`); });
  const all = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const unknown = only.find((id) => !all.includes(id));
  if (unknown) throw new ModuleError("evaluation", "not_found", `Không có case "${unknown}". Có: ${all.join(", ")}`);
  const ids = only.length ? all.filter((id) => only.includes(id)) : all;
  if (!ids.length) throw new ModuleError("evaluation", "invalid_input", "Golden set trống");
  const cases = await Promise.all(ids.map((id) => loadCase(root, id)));
  const hash = createHash("sha256");
  for (const id of ids) for (const f of await filesIn(path.join(root, id))) hash.update(`${id}/${f}\0`).update(await readFile(path.join(root, id, f))).update("\0");
  return { cases, digest: hash.digest("hex").slice(0, 12) };
}
