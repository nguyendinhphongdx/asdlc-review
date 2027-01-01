import type { RequestHandler } from "express";
import { roleIn } from "./workspaces/repository";

export type Role = "member" | "owner";

/** Any signed-in user. Says nothing about which workspace they belong to. */
export const requireLogin: RequestHandler = (req, res, next) =>
  req.session?.userId ? next() : res.status(401).json({ error: "unauthenticated" });

/** Signed-in user must hold at least `role` in the workspace named by `:id`. */
export const requireRole = (role: Role): RequestHandler => async (req, res, next) => {
  const actual = await roleIn(req.params.id!, req.session!.userId);
  if (actual === "owner" || (actual === "member" && role === "member")) return next();
  return res.status(403).json({ error: "forbidden" });
};
