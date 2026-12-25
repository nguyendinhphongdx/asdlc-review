import type { DashboardDto, InboxDto, LeaderboardRow, OverviewStats, Paged, RepoDto, RunListItemDto } from "@mrd/contracts";
import { qs, request } from "../../kernel/http.js";
export const getOverview = (days: number) => request<OverviewStats>(`/api/overview${qs({ days })}`);
export const getDashboard = (days: number) => request<DashboardDto>(`/api/dashboard${qs({ days })}`);
export const getLeaders = (days: number) => request<LeaderboardRow[]>(`/api/leaderboard${qs({ days })}`);
export const getRepoNames = () => request<RepoDto[]>("/api/repos");
export const getInbox = () => request<InboxDto>("/api/inbox");
export const listFailedRuns = () => request<Paged<RunListItemDto>>(`/api/reviews${qs({ status: "failed", limit: 50 })}`);
