import type { MrDiscussionDto, UsageEntryDto, MrFileDiffDto, InboxDto, ChatImageDto, ChatReplyDto, ChatStateDto, LessonDto, NoteDto, DiscoverMrDto, DiscoverProjectDto, FrameworkInfoDto, Paged, RequestReviewResultDto, RunDetailDto, RunListItemDto, ChatViewingDto, ChatRefDto } from "@mrd/contracts";
import { qs, request } from "../../kernel/http.js";
export const listRuns = (p: { limit?: number; offset?: number; minScore?: number; maxScore?: number; status?: string }) =>
  request<Paged<RunListItemDto>>(`/api/reviews${qs(p)}`);
export const getRun = (id: string) => request<RunDetailDto>(`/api/reviews/${id}`);
/** Dừng một lần review đang chờ/đang chạy. */
export const cancelRun = (runId: string) => request<{ status: "cancelling" | "cancelled" }>(`/api/reviews/${runId}/cancel`, { method: "POST", json: {} });
/** Chi phí/token theo từng lần gọi AI của một run (review, T2/T3/T4, chat). */
export const getRunUsage = (runId: string) => request<UsageEntryDto[]>(`/api/reviews/${runId}/usage`);
export const requestReview = (url: string) => request<RequestReviewResultDto>("/api/reviews", { method: "POST", json: { url } });
export const rerun = (mrId: string) => request<RequestReviewResultDto>(`/api/mrs/${mrId}/rerun`, { method: "POST", json: {} });
export const setFeedback = (findingId: string, feedback: "agree" | "disagree" | "fixed" | null) =>
  request<void>(`/api/findings/${findingId}/feedback`, { method: "POST", json: { feedback } });
export const listFrameworks = () => request<FrameworkInfoDto[]>("/api/frameworks");
export const discoverProjects = (q: string) => request<DiscoverProjectDto[]>(`/api/discover/projects${qs({ q })}`);
export const discoverMrs = (project: string, state: string, q: string) => request<DiscoverMrDto[]>(`/api/discover/mrs${qs({ project, state, q })}`);
export { openRunStream } from "../../kernel/stream.js";
export const getChat = (mrId: string) => request<ChatStateDto>(`/api/mrs/${mrId}/chat`);
export const sendChat = (mrId: string, text: string, images: ChatImageDto[] = [], viewing?: ChatViewingDto, refs: ChatRefDto[] = []) => request<ChatReplyDto>(`/api/mrs/${mrId}/chat`, { method: "POST", json: { text, images, ...(viewing ? { viewing } : {}), ...(refs.length ? { refs } : {}) } });
export const approveLesson = (id: string) => request<LessonDto>(`/api/lessons/${id}/approve`, { method: "POST", json: {} });
export const rejectLesson = (id: string) => request<LessonDto>(`/api/lessons/${id}/reject`, { method: "POST", json: {} });
export const deleteLesson = (id: string) => request<void>(`/api/lessons/${id}`, { method: "DELETE" });
export const getDiscussion = (repoId: string, iid: number) => request<MrDiscussionDto>(`/api/inbox/${repoId}/${iid}/discussion`);
export const sendReply = (repoId: string, iid: number, body: string, threadId?: string) => request<{ ok: boolean }>(`/api/inbox/${repoId}/${iid}/discussion`, { method: "POST", json: { body, ...(threadId ? { threadId } : {}) } });
export const listNotes = (mrId: string) => request<NoteDto[]>(`/api/mrs/${mrId}/notes`);
export const addNote = (mrId: string, text: string) => request<NoteDto>(`/api/mrs/${mrId}/notes`, { method: "POST", json: { text } });
export const deleteNote = (id: string) => request<void>(`/api/notes/${id}`, { method: "DELETE" });
export const getInbox = () => request<InboxDto>("/api/inbox");
export const refreshInbox = () => request<InboxDto>("/api/inbox/refresh", { method: "POST", json: {} });
export const approveAction = (id: string) => request<{ note: string }>(`/api/actions/${id}/approve`, { method: "POST", json: {} });
export const dismissAction = (id: string) => request<unknown>(`/api/actions/${id}/dismiss`, { method: "POST", json: {} });
/** Đọc nội dung tệp đính kèm (blob:/data: URL do trình duyệt tạo). */
export const readAttachmentText = async (url: string) => (await fetch(url)).text();
export const getMrDiff = (mrId: string) => request<{ files: MrFileDiffDto[] }>(`/api/mrs/${mrId}/diff`);

/** Đăng (hoặc cập nhật) comment tổng hợp với nội dung đã sửa. */
export const saveRunDraft = (runId: string, body: string) => request<{ ok: boolean }>(`/api/reviews/${runId}/draft`, { method: "PUT", json: { body } });
export const postRunComment = (runId: string, body: string) => request<{ url: string | null }>(`/api/reviews/${runId}/comment`, { method: "POST", json: { body } });
/** Merge MR trên nền tảng (đã có hộp xác nhận ở UI). */
export const setReviewed = (runId: string, reviewed: boolean) => request<{ ok: boolean }>(`/api/reviews/${runId}/reviewed`, { method: "PUT", json: { reviewed } });
export const getMergeOptions = (mrId: string) => request<{ squash: boolean; commits: number; conflicts: boolean; flagged: boolean }>(`/api/mrs/${mrId}/merge-options`);
export const mergeMr = (mrId: string, squash?: boolean) => request<{ state: string }>(`/api/mrs/${mrId}/merge`, { method: "POST", json: squash === undefined ? {} : { squash } });
/** Đánh dấu / đóng MR theo repo + số MR (dùng được cả với MR chưa review lần nào). */
export const setMrFlag = (repoId: string, iid: number, flagged: boolean) => request<{ ok: boolean }>(`/api/inbox/${repoId}/${iid}/flag`, { method: "PUT", json: { flagged } });
export const closeMr = (repoId: string, iid: number) => request<{ state: string }>(`/api/inbox/${repoId}/${iid}/close`, { method: "POST", json: {} });
export const setRoutingWrong = (runId: string, wrong: boolean) => request<{ ok: true }>(`/api/reviews/${runId}/routing-wrong`, { method: "PUT", json: { wrong } });
