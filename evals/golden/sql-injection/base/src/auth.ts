import type { NextFunction, Request, Response } from "express";

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.session?.role !== "admin") return res.status(403).json({ error: "forbidden" });
  return next();
}
