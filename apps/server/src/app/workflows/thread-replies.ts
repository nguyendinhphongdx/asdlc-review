import type { Finding, MrNoteDto, Rubric } from "@mrd/contracts";
import type { ReviewUsage, ThreadRepliesRequest, ThreadReply } from "../../modules/reviewer/index.js";
import type { Modules } from "../modules.js";
import { readInside } from "./evidence.js";

const MAX_THREADS = 8;
const NEAR = 5;

export interface PendingThread { id: string; file: string; line: number | null; notes: MrNoteDto[]; latest: string }

/** Luồng góp ý theo dòng của app mà người đã nói sau cùng (chưa đóng): đang chờ app trả lời. */
export function pendingThreads(notes: MrNoteDto[]): PendingThread[] {
  const byThread = new Map<string, MrNoteDto[]>();
  for (const n of notes) byThread.set(n.threadId, [...(byThread.get(n.threadId) ?? []), n]);
  return [...byThread.entries()].flatMap(([id, list]) => {
    const root = list[0]!, last = list.at(-1)!;
    return root.fromApp && root.file && !root.resolved && !last.fromApp ? [{ id, file: root.file, line: root.line, notes: list, latest: last.createdAt }] : [];
  });
}

/** Finding có phải chính là điểm đang bàn trong luồng này không (cùng file và gần dòng, hoặc cùng tiêu đề). */
export const sameSpot = (f: { file?: string | null | undefined; lineStart?: number | null | undefined; title: string }, t: PendingThread) =>
  f.file === t.file && (t.notes[0]!.body.includes(f.title) || (f.lineStart != null && t.line != null && Math.abs(f.lineStart - t.line) <= NEAR));

/** Ghép dữ liệu gửi AI: trao đổi trong luồng và đoạn code hiện tại quanh chỗ đó. */
export async function threadsForReply(dir: string, pending: PendingThread[], findings: Finding[]) {
  return Promise.all(pending.slice(-MAX_THREADS).map(async (t) => {
    const lines = (await readInside(dir, t.file))?.split("\n") ?? [];
    const from = Math.max(0, (t.line ?? 1) - 15);
    return {
      id: t.id, file: t.file, line: t.line, stillReported: findings.some((f) => sameSpot(f, t)),
      comments: t.notes.slice(-8).map((n) => ({ author: n.author, isApp: n.fromApp, text: n.body.slice(0, 1200) })),
      code: lines.slice(from, from + 31).map((l, i) => `${from + i + 1}: ${l}`).join("\n").slice(0, 4000),
    };
  }));
}

/**
 * Chữ do AI viết sau khi đọc comment không tin cậy, lại đăng bằng token của người dùng:
 * vô hiệu lệnh nhanh GitLab (`/merge`, `/approve` đầu dòng) và lời gọi bot (tránh tự kích hoạt review).
 */
export function safeReply(text: string, botMention: string, marker: string): string {
  const clean = text.split(botMention).join(botMention.replace("@", "")).replace(/<!--/g, "&lt;!--").replace(/^([ \t>]*)\//gm, "$1\\/");
  return `${clean.slice(0, 2000)}\n\n${marker}`;
}

/**
 * Bước "đáp lại": đọc phản hồi trong từng luồng, đối chiếu code, trả câu trả lời và bỏ những finding AI đã nhận là ổn.
 * MR đã đạt ngưỡng điểm thì dừng, không đôi co thêm. Lỗi ở đây không làm hỏng lượt review.
 */
export async function answerPending(i: {
  m: Pick<Modules, "settings" | "scoring" | "reviewer">; pending: PendingThread[]; findings: Finding[]; rubric: Rubric; changedLines: number;
  request: Omit<ThreadRepliesRequest, "threads" | "signal">; signal: AbortSignal | undefined; emit: (level: "info" | "warn", message: string) => void;
}): Promise<{ findings: Finding[]; replies: ThreadReply[]; usage?: ReviewUsage }> {
  const skip = { findings: i.findings, replies: [] };
  if (!i.pending.length) return skip;
  const passScore = await i.m.settings.get("passScore");
  const now = i.m.scoring.score({ rubric: i.rubric, findings: i.findings, changedLines: i.changedLines }).total;
  if (now >= passScore) {
    i.emit("info", `${i.pending.length} luồng có phản hồi; MR đã đạt ${now} điểm (ngưỡng ${passScore}) nên không trả lời thêm`);
    return skip;
  }
  try {
    const threads = await threadsForReply(i.request.workdir, i.pending, i.findings);
    const r = await i.m.reviewer.answerThreads({ ...i.request, threads, ...(i.signal ? { signal: i.signal } : {}) });
    const closed = i.pending.filter((t) => r.replies.some((x) => x.id === t.id && x.stance !== "keep"));
    i.emit("info", `Đã đọc ${threads.length} luồng có phản hồi: nhận ${closed.length}, giữ ý ${r.replies.length - closed.length}`);
    return { findings: i.findings.filter((x) => x.source !== "ai" || !closed.some((t) => sameSpot(x, t))), replies: r.replies, usage: r.usage };
  } catch (err) {
    if (i.signal?.aborted) throw err;
    i.emit("warn", `Không soạn được câu trả lời cho comment (${String((err as Error)?.message ?? err).slice(0, 160)})`);
    return skip;
  }
}
