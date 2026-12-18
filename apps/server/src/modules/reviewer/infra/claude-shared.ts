import { randomUUID } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { ModuleError } from "../../../kernel/errors.js";
import type { Provider, RunResult, SharedRun } from "../domain/types.js";

type OpenInput = Parameters<NonNullable<Provider["openShared"]>>[0];
type RunWith = (input: Parameters<Provider["run"]>[0], sessionArgs: string[]) => Promise<RunResult>;

/** Lỗi cho thấy CLI không resume/fork được (bản cũ, file session mất): lượt đó chạy độc lập thay vì hỏng. */
const CANNOT_FORK = /No conversation found|unknown option/i;

/** Xoá transcript (có chứa code của MR) mà CLI đã lưu cho các session này. */
async function removeSessions(ids: Set<string>, configDir: string | undefined): Promise<void> {
  const root = path.join(configDir || path.join(homedir(), ".claude"), "projects");
  const projects = await readdir(root).catch(() => [] as string[]);
  await Promise.all(projects.flatMap((p) => [...ids].flatMap((id) => [
    rm(path.join(root, p, `${id}.jsonl`), { force: true }),
    rm(path.join(root, p, id), { recursive: true, force: true }),
  ]))).catch(() => undefined);
}

/** Session gốc nạp `context` một lần; mỗi lượt sau là `--resume <gốc> --fork-session`, ăn prompt cache của gốc. */
export async function openClaudeShared(input: OpenInput, runWith: RunWith, configDir: string | undefined): Promise<SharedRun> {
  const { context, ...common } = input;
  // Id đặt trước khi spawn: kể cả lượt bị kill giữa chừng vẫn biết file nào cần xoá.
  const ids = new Set<string>();
  const newId = () => { const id = randomUUID(); ids.add(id); return id; };
  const baseId = newId();
  let opening: RunResult;
  try {
    opening = await runWith({ ...common, user: context }, ["--session-id", baseId]);
  } catch (err) {
    await removeSessions(ids, configDir);
    throw err;
  }
  const baseCost = opening.costUsd ?? 0;
  return {
    opening,
    async run(turn) {
      const args = { model: input.model, system: input.system, workdir: input.workdir, ...turn };
      try {
        const out = await runWith(args, ["--resume", baseId, "--fork-session", "--session-id", newId()]);
        // total_cost_usd của session resume cộng dồn cả session gốc; trừ ra để không tính gốc nhiều lần.
        return out.costUsd != null && out.costUsd >= baseCost ? { ...out, costUsd: out.costUsd - baseCost } : out;
      } catch (err) {
        if (!(err instanceof ModuleError) || !CANNOT_FORK.test(err.message)) throw err;
        return runWith({ ...args, user: `${context}\n\n${turn.user}` }, ["--no-session-persistence"]);
      }
    },
    dispose: () => removeSessions(ids, configDir),
  };
}
