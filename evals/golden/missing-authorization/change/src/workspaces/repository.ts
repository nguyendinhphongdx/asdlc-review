import { db } from "../db";
import type { Role } from "../auth";

export const listMembers = (workspaceId: string) => db("members").where({ workspaceId }).select("userId", "role");

export const addMember = (workspaceId: string, userId: string) => db("members").insert({ workspaceId, userId, role: "member" });

export const removeMember = (workspaceId: string, userId: string) => db("members").where({ workspaceId, userId }).delete();

export const roleIn = async (workspaceId: string, userId: string): Promise<Role | null> =>
  (await db("members").where({ workspaceId, userId }).first("role"))?.role ?? null;
