import type { CommentPostDto, RunDetailDto } from "@mrd/contracts";
import { request } from "../../kernel/http.js";

export const getCommentPosts = () => request<CommentPostDto[]>("/api/comments?limit=200");
export const getStartedRun = (runId: string) => request<RunDetailDto>(`/api/reviews/${encodeURIComponent(runId)}`);
