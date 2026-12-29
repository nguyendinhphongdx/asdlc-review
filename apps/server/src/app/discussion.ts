import type { MrDiscussionDto, MrNoteDto } from "@mrd/contracts";
import type { Discussion, MrInfo } from "../modules/scm/index.js";
import type { Modules } from "./modules.js";
import { pendingThreads } from "./workflows/thread-replies.js";

/** Ghép thông tin "ai viết": comment của app nhận ra bằng marker ẩn (token dùng chung với người nên không dựa vào tên). */
export function toDiscussionDto(d: Discussion, mrAuthor: string, markers: string[]): MrDiscussionDto {
  return {
    notes: d.notes.map((n) => ({
      ...n, createdAt: n.createdAt.toISOString(), body: n.body.replace(/<!--[\s\S]*?-->/g, "").trim(),
      fromApp: markers.some((m) => n.body.includes(m)), fromAuthor: n.author.toLowerCase() === mrAuthor.toLowerCase(),
    })),
    commits: d.commits.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
  };
}

/** Comment của tác giả sau mốc `since` mà chưa người nào khác trả lời. Comment app tự đăng không tính là trả lời. */
export function unansweredByAuthor(notes: MrNoteDto[], since: string): number {
  const answered = notes.filter((n) => !n.fromApp && !n.fromAuthor).reduce((t, n) => (n.createdAt > t ? n.createdAt : t), since);
  return notes.filter((n) => n.fromAuthor && !n.fromApp && n.createdAt > answered).length;
}

const MAX_NOTES = 30, MAX_EACH = 800, MAX_TOTAL = 8000;

/** Phần trao đổi của người đưa cho AI: mới nhất được ưu tiên; trả lời trong luồng của app thì nêu rõ đang trả lời góp ý nào. */
export function discussionForReview(notes: MrNoteDto[]): { author: string; text: string; isAuthor: boolean; file: string | null; line: number | null; replyTo: string | null; at: string }[] {
  const roots = new Map<string, MrNoteDto>();
  for (const n of notes) if (!roots.has(n.threadId)) roots.set(n.threadId, n);
  const out: ReturnType<typeof discussionForReview> = [];
  let used = 0;
  for (const n of notes.filter((x) => !x.fromApp && x.body).slice(-MAX_NOTES).reverse()) {
    const text = n.body.slice(0, MAX_EACH);
    if ((used += text.length) > MAX_TOTAL) break;
    const root = roots.get(n.threadId)!;
    out.unshift({ at: n.createdAt, author: n.author, text, isAuthor: n.fromAuthor, file: n.file, line: n.line, replyTo: root.id !== n.id && root.fromApp ? root.body.split("\n").find((l) => l.trim())?.slice(0, 160) ?? null : null });
  }
  return out;
}

/** Đọc comment cho lượt review; lỗi thì review vẫn chạy, chỉ ghi vào nhật ký. */
export async function readForReview(m: Modules, mr: MrInfo, emit: (level: "info" | "warn", message: string) => void) {
  try {
    const d = await m.scm.listDiscussion(mr.platform, mr.projectPath, mr.iid);
    const { notes } = toDiscussionDto(d, mr.authorUsername, [m.publisher.summaryMarker, m.publisher.inlineMarker]);
    const list = discussionForReview(notes);
    if (list.length) emit("info", `Đọc ${list.length} comment của người trên MR`);
    return { list, pending: pendingThreads(notes) };
  } catch (err) {
    emit("warn", `Không đọc được comment trên MR, review tiếp mà không có chúng (${String(err).slice(0, 120)})`);
    return { list: [], pending: [] };
  }
}

/** Tác giả viết thêm sau lần review trước: có thể đang phản biện góp ý ở file không đổi, nên không được bê nguyên kết quả cũ. */
export const authorRepliedSince = (list: { isAuthor: boolean; at: string }[], since: Date) => list.some((n) => n.isAuthor && n.at > since.toISOString());
