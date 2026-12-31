import type { SyncBackupDto, SyncDiffDto, SyncResultDto, SyncStatusDto } from "@mrd/contracts";
import { request } from "../../kernel/http.js";

export const getSync = (refresh = false) => request<SyncStatusDto>(`/api/sync${refresh ? "?refresh=1" : ""}`);
export const connectSync = (b: { url: string; password: string; machineName: string; token: string; branch: string }) => request<SyncResultDto>("/api/sync/connect", { method: "POST", json: { ...b, token: b.token || undefined, machineName: b.machineName || undefined, branch: b.branch || undefined } });
export const disconnectSync = () => request<unknown>("/api/sync/disconnect", { method: "POST", json: {} });
export const setAutoSync = (patch: { autoSync?: boolean; pushEveryMin?: number }) => request<unknown>("/api/sync/auto-sync", { method: "PUT", json: patch });
export const pushSync = () => request<SyncResultDto>("/api/sync/push", { method: "POST", json: {} });
export const pullSync = () => request<SyncResultDto>("/api/sync/pull", { method: "POST", json: {} });
export const mergeSync = (choices: Record<string, "mine" | "theirs">) => request<SyncResultDto>("/api/sync/merge", { method: "POST", json: { choices } });
export const restoreSync = (id: string) => request<SyncResultDto>("/api/sync/restore", { method: "POST", json: { id } });
export const claimRunner = () => request<SyncResultDto>("/api/sync/runner", { method: "POST", json: {} });
export const exportData = (password: string) => request<{ data: string }>("/api/sync/export", { method: "POST", json: { password } });
export const importData = (data: string, password: string) => request<SyncResultDto>("/api/sync/import", { method: "POST", json: { data, password } });
export const discardLocal = () => request<SyncResultDto>("/api/sync/discard", { method: "POST", json: {} });
export const getBackups = () => request<SyncBackupDto[]>("/api/sync/backups");
export const restoreBackup = (name: string, password: string) => request<SyncResultDto>("/api/sync/backups/restore", { method: "POST", json: { name, password: password || undefined } });
export const diffVersion = (id: string) => request<SyncDiffDto>(`/api/sync/versions/${encodeURIComponent(id)}/diff`);
export const exportVersion = (id: string, password: string) => request<{ data: string }>(`/api/sync/versions/${encodeURIComponent(id)}/export`, { method: "POST", json: { password } });
