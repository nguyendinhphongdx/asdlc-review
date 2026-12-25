import type { MemberDto, MemberProfileDto, MemberSummaryDto } from "@mrd/contracts";
import { request } from "../../kernel/http.js";
export interface MemberInputDto { displayName: string; email?: string | null; team?: string | null; role?: string | null; active?: boolean; identities?: { platform: string; username: string }[] }
export const listMembers = () => request<MemberDto[]>("/api/members");
export const createMember = (m: MemberInputDto) => request<MemberDto>("/api/members", { method: "POST", json: m });
export const updateMember = (id: string, m: Partial<MemberInputDto>) => request<MemberDto>(`/api/members/${id}`, { method: "PATCH", json: m });
export const deleteMember = (id: string) => request<void>(`/api/members/${id}`, { method: "DELETE" });
export const listSummaries = () => request<MemberSummaryDto[]>("/api/member-summaries");
export const getProfile = (id: string) => request<MemberProfileDto>(`/api/members/${id}/profile`);
export const createPlan = (id: string) => request<MemberProfileDto>(`/api/members/${id}/plans`, { method: "POST", json: {} });
export const deletePlan = (planId: string) => request<void>(`/api/member-plans/${planId}`, { method: "DELETE" });
