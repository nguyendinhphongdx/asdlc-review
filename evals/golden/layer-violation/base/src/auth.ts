import type { RequestHandler } from "express";

export const requireMember: RequestHandler = (req, res, next) =>
  req.session?.userId ? next() : res.status(401).end();
