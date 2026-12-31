import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ModuleError } from "../../../kernel/errors.js";
import { run } from "../../../kernel/exec.js";
import { codexActivity, createCodexEventReader } from "../domain/codex-events.js";
import { explainCodexFailure, isModelRejected, normalizeCodexModel } from "../domain/codex-errors.js";
import { withShellNotes } from "../domain/codex-shell.js";
import { REVIEW_JSON_SCHEMA } from "../domain/schema.js";
import type { Provider, ProviderDescriptor } from "../domain/types.js";

export interface CodexCliOptions {
  bin: string;
  model: string;
  timeoutMs: number;
}

export const codexCliDescriptor: ProviderDescriptor = {
  id: "codex-cli", label: "Codex CLI", kind: "cli",
  capabilities: { review: true, chat: true, repoAccess: true, shell: true, chatTools: true, images: true },
  auth: { type: "none" },
  // Danh sách model phụ thuộc tài khoản Codex (ChatGPT hay API key): chỉ gợi ý model nhẹ mà tài khoản ChatGPT thường dùng được.
  // Model khác: chọn "Khác…" rồi bấm "Kiểm tra". Để trống = model trong ~/.codex/config.toml.
  models: [{ value: "gpt-6-luna", label: "GPT-6 Luna (nhanh, rẻ; tuỳ tài khoản)" }],
};

export function codexCliProvider(o: CodexCliOptions): Provider {
  return {
    descriptor: codexCliDescriptor,
    testCommand: (model) => { const m = normalizeCodexModel(model || o.model); return `${o.bin} exec --ephemeral -s read-only --skip-git-repo-check${m ? ` -m ${m}` : ""} "reply with the word OK"`; },
    /**
     * Chat: văn bản tự do (không ép schema), có thể kèm ảnh và tool MCP của app. Chạy chỉ-đọc, không hỏi xác nhận
     * (exec không tương tác), và bỏ `~/.codex/config.toml` để plugin/MCP riêng của người dùng không lọt vào chat.
     */
    async ask({ model, system, user, workdir, images, tools, onStep }) {
      const mdl = normalizeCodexModel(model || o.model);
      const tmp = await mkdtemp(path.join(tmpdir(), "mrd-codex-chat-"));
      try {
        const outFile = path.join(tmp, "out.txt");
        const imageFiles: string[] = [];
        for (const [i, img] of (images ?? []).entries()) {
          const f = path.join(tmp, `img-${i}.${img.mediaType.split("/")[1]}`);
          await writeFile(f, Buffer.from(img.data, "base64"));
          imageFiles.push(f);
        }
        const mcp = tools ? tools.mcpName.replace(/[^A-Za-z0-9_-]/g, "_") : "";
        const args = [
          "exec", "-s", "read-only", "-C", workdir, "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--json",
          "-c", 'approval_policy="never"',
          ...(tools ? ["-c", `mcp_servers.${mcp}.url=${JSON.stringify(tools.mcpUrl)}`, "-c", `mcp_servers.${mcp}.default_tools_approval_mode="approve"`] : []),
          "-o", outFile, ...(mdl ? ["-m", mdl] : []),
          ...imageFiles.flatMap((f) => ["-i", f]),
          "--", "-",
        ];
        const reader = createCodexEventReader();
        const res = await run(o.bin, args, { cwd: workdir, input: `${withShellNotes(system, process.platform)}\n\n${user}`, timeoutMs: Math.min(o.timeoutMs, tools ? 420_000 : 180_000), allowFailure: true, onStdoutLine: (l) => { if (reader.feed(l)) onStep?.(reader.steps); } });
        const text = (await readFile(outFile, "utf8").catch(() => "")).trim() || reader.final.trim();
        if (!text) {
          const hint = isModelRejected(`${res.stderr}\n${res.stdout}`) ? " → Tài khoản Codex không dùng được model này: đổi model chat ở Cài đặt → Review." : "";
          throw new ModuleError("reviewer", "upstream_error", `codex CLI không trả lời (${reader.error || explainCodexFailure(res.code, res.stderr, res.stdout)})${hint}`);
        }
        return { text, costUsd: null, steps: reader.steps, ...(reader.tokens ? { tokens: reader.tokens } : {}) };
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    },
    async run({ model, system, user, workdir, onActivity, schema, signal }) {
      const mdl = normalizeCodexModel(model || o.model);
      const tmp = await mkdtemp(path.join(tmpdir(), "mrd-codex-"));
      try {
        const schemaFile = path.join(tmp, "schema.json");
        const outFile = path.join(tmp, "out.json");
        await writeFile(schemaFile, JSON.stringify(schema ?? REVIEW_JSON_SCHEMA));
        const exec = (m: string) => run(o.bin, ["exec", "-s", "read-only", "-C", workdir, "--skip-git-repo-check", "--ephemeral", "--json", "--output-schema", schemaFile, "-o", outFile, ...(m ? ["-m", m] : []), "-"], { cwd: workdir, input: `${withShellNotes(system, process.platform)}\n\n${user}`, timeoutMs: o.timeoutMs, allowFailure: true, onStdoutLine: (l) => { const a = codexActivity(l); if (a) onActivity?.(a); }, ...(signal ? { signal } : {}) });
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
