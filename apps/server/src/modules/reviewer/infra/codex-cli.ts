import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ModuleError } from "../../../kernel/errors.js";
import { run } from "../../../kernel/exec.js";
import { explainCodexFailure } from "../domain/codex-errors.js";
import { REVIEW_JSON_SCHEMA } from "../domain/schema.js";
import type { Provider, ProviderDescriptor } from "../domain/types.js";

export interface CodexCliOptions {
  bin: string;
  model: string;
  timeoutMs: number;
}

export const codexCliDescriptor: ProviderDescriptor = {
  id: "codex-cli", label: "Codex CLI", kind: "cli",
  // Chat chưa hỗ trợ: cách gọi hiện tại gắn với schema JSON của review.
  capabilities: { review: true, chat: false, repoAccess: true, chatTools: false, images: false },
  auth: { type: "none" },
  models: [{ value: "gpt-5.5", label: "GPT-5.5 (mới nhất)" }, { value: "gpt-5.4", label: "GPT-5.4" }, { value: "gpt-5.4-mini", label: "GPT-5.4 mini (nhanh, rẻ)" }],
};

export function codexCliProvider(o: CodexCliOptions): Provider {
  return {
    descriptor: codexCliDescriptor,
    async run({ model, system, user, workdir, onActivity, schema, signal }) {
      const mdl = model || o.model;
      const tmp = await mkdtemp(path.join(tmpdir(), "mrd-codex-"));
      try {
        const schemaFile = path.join(tmp, "schema.json");
        const outFile = path.join(tmp, "out.json");
        await writeFile(schemaFile, JSON.stringify(schema ?? REVIEW_JSON_SCHEMA));
        const args = ["exec", "-s", "read-only", "-C", workdir, "--skip-git-repo-check", "--ephemeral", "--output-schema", schemaFile, "-o", outFile, ...(mdl ? ["-m", mdl] : []), "-"];
        const res = await run(o.bin, args, { cwd: workdir, input: `${system}\n\n${user}`, timeoutMs: o.timeoutMs, allowFailure: true, onStdoutLine: (l) => onActivity?.({ kind: "ai", message: l.replace(/\s+/g, " ").slice(0, 240) }), ...(signal ? { signal } : {}) });
        const text = await readFile(outFile, "utf8").catch(() => "");
        if (!text.trim()) throw new ModuleError("reviewer", "upstream_error", `codex CLI không trả kết quả (${explainCodexFailure(res.code, res.stderr, res.stdout)})`);
        return { text, model: mdl || "codex", costUsd: null };
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    },
  };
}
