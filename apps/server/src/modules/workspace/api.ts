import path from "node:path";
import { parseNumstat, safeName, truncateDiff, type NumstatEntry } from "./domain/numstat.js";
import { addWorktree, diffAgainstBase, diffSince, filesSince, isAncestor, ensureBare, gitRunner, removeWorktree, resolveBase, sanitizeWorktree } from "./infra/git.js";

export interface WorkspaceDeps {
  /** Chuỗi cố định hoặc hàm (để đổi thư mục lúc chạy mà không dựng lại module). */
  reposDir: string | (() => string);
  runsDir: string | (() => string);
  keepWorktrees?: boolean;
}

export interface PrepareRequest {
  /** Khoá ổn định của repo, vd "gitlab/group/repo". */
  repoKey: string;
  runId: string;
  cloneUrl: string;
  /** Giá trị header `Authorization` cho git HTTPS (không ghi vào .git/config). */
  authHeader?: string;
  /** Chuỗi cần che trong log/lỗi. */
  secrets?: string[];
  targetBranch: string;
  /** Ref chứa head của MR, vd `refs/merge-requests/12/head` hoặc `refs/pull/12/head`. */
  headRef: string;
  headSha: string;
  baseSha?: string | null;
  /** Ngân sách ký tự cho diff trả về. */
  diffBudgetChars?: number;
  /** Head đã review ở lượt trước. Nếu là tổ tiên của headSha, trả thêm `incremental` (chỉ phần mới). */
  sinceSha?: string | null;
}

/** Phần thay đổi kể từ lần review trước (chỉ gồm file thuộc diff của MR). */
export interface IncrementalDelta {
  sinceSha: string;
  /** File đổi kể từ `sinceSha` và vẫn nằm trong diff của MR. */
  files: string[];
  diff: string;
  diffForPrompt: string;
  omittedFiles: string[];
}

export interface PreparedWorkspace {
  dir: string;
  baseSha: string;
  headSha: string;
  /** Diff đầy đủ (không cắt). */
  diff: string;
  /** Diff đã cắt theo ngân sách để đưa vào prompt. */
  diffForPrompt: string;
  omittedFiles: string[];
  numstat: NumstatEntry[];
  /** Có khi `sinceSha` hợp lệ (tồn tại, là tổ tiên của head, khác head). */
  incremental?: IncrementalDelta;
  dispose(): Promise<void>;
}

export interface WorkspaceApi {
  prepare(req: PrepareRequest): Promise<PreparedWorkspace>;
}

export function createWorkspaceModule(deps: WorkspaceDeps): WorkspaceApi {
  return {
    async prepare(req) {
      const bareDir = path.join(typeof deps.reposDir === "function" ? deps.reposDir() : deps.reposDir, `${safeName(req.repoKey)}.git`);
      const wtDir = path.join(typeof deps.runsDir === "function" ? deps.runsDir() : deps.runsDir, req.runId);
      const git = gitRunner({ auth: req.authHeader, secrets: req.secrets ?? [] });

      await ensureBare(git, bareDir, req.cloneUrl, [
        `+refs/heads/${req.targetBranch}:refs/heads/${req.targetBranch}`,
        `+${req.headRef}:refs/mrd/${safeName(req.headRef)}`,
      ]);
      const baseSha = await resolveBase(bareDir, req.baseSha, `refs/heads/${req.targetBranch}`, req.headSha);
      await addWorktree(bareDir, wtDir, req.headSha);
      await sanitizeWorktree(wtDir);

      const { diff, numstat } = await diffAgainstBase(wtDir, baseSha, req.headSha);
      const budget = req.diffBudgetChars ?? 120_000;
      const cut = truncateDiff(diff, budget);
      const parsed = parseNumstat(numstat);
      let incremental: IncrementalDelta | undefined;
      if (req.sinceSha && req.sinceSha !== req.headSha && (await isAncestor(bareDir, req.sinceSha, req.headSha))) {
        const inMr = new Set(parsed.map((e) => e.file));
        const files = (await filesSince(wtDir, req.sinceSha, req.headSha)).filter((f) => inMr.has(f));
        const d = await diffSince(wtDir, req.sinceSha, req.headSha, files);
        const dc = truncateDiff(d, budget);
        incremental = { sinceSha: req.sinceSha, files, diff: d, diffForPrompt: dc.text, omittedFiles: dc.omitted };
      }
      return {
        dir: wtDir,
        baseSha,
        headSha: req.headSha,
        diff,
        diffForPrompt: cut.text,
        omittedFiles: cut.omitted,
        numstat: parsed,
        incremental,
        async dispose() {
          if (!deps.keepWorktrees) await removeWorktree(bareDir, wtDir);
        },
      };
    },
  };
}
