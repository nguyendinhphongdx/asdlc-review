import type { CommentPostDto } from "@mrd/contracts";
import { request } from "../../kernel/http.js";

export const getCommentPosts = () => request<CommentPostDto[]>("/api/comments?limit=200");
