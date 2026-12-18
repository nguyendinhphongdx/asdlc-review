import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ModuleError } from "../../../kernel/errors.js";
import { run } from "../../../kernel/exec.js";
import { explainCodexFailure, isModelRejected, normalizeCodexModel } from "../domain/codex-errors.js";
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
  // Danh sách model phụ thuộc tài khoản Codex (ChatGPT hay API key): chỉ gợi ý model nhẹ mà tài khoản ChatGPT thường dùng được.
  // Model khác: chọn "Khác…" rồi bấm "Kiểm tra". Để trống = model trong ~/.codex/config.toml.
  models: [{ value: "gpt-6-luna", label: "GPT-6 Luna (nhanh, rẻ; tuỳ tài khoản)" }],
};

export function codexCliProvider(o: CodexCliOptions): Provider {
  return {
    descriptor: codexCliDescriptor,
    testCommand: (model) => { const m = normalizeCodexModel(model || o.model); return `${o.bin} exec --ephemeral -s read-only --skip-git-repo-check${m ? ` -m ${m}` : ""} "reply with the word OK"`; },
    async run({ model, system, user, workdir, onActivity, schema, signal }) {
      const mdl = normalizeCodexModel(model || o.model);
      const tmp = await mkdtemp(path.join(tmpdir(), "mrd-codex-"));
      try {
        const schemaFile = path.join(tmp, "schema.json");
        const outFile = path.join(tmp, "out.json");
        await writeFile(schemaFile, JSON.stringify(schema ?? REVIEW_JSON_SCHEMA));
        const exec = (m: string) => run(o.bin, ["exec", "-s", "read-only", "-C", workdir, "--skip-git-repo-check", "--ephemeral", "--output-schema", schemaFile, "-o", outFile, ...(m ? ["-m", m] : []), "-"], { cwd: workdir, input: `${system}\n\n${user}`, timeoutMs: o.timeoutMs, allowFailure: true, onStdoutLine: (l) => onActivity?.({ kind: "ai", message: l.replace(/\s+/g, " ").slice(0, 240) }), ...(signal ? { signal } : {}) });
        const res = await exec(mdl);
        const text = await readFile(outFile, "utf8").catch(() => "");
        if (!text.trim()) {
          const hint = isModelRejected(`${res.stderr}\n${res.stdout}`) ? " → Tài khoản Codex không dùng được model này: vào Cài đặt → Model review, chọn 'Khác…' và gõ một model mà `codex` (lệnh /model) liệt kê cho tài khoản của bạn." : "";
          throw new ModuleError("reviewer", "upstream_error", `codex CLI không trả kết quả (${explainCodexFailure(res.code, res.stderr, res.stdout)})${hint}`);
        }
        return { text, model: mdl || "codex", costUsd: null };
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    },
  };
}
