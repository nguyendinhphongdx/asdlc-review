import { Router } from "express";
import { requireLogin, requireRole } from "../auth";
import * as repository from "./repository";

export const workspaceRoutes = Router();
workspaceRoutes.use(requireLogin);

workspaceRoutes.get("/workspaces/:id/members", requireRole("member"), async (req, res) => {
  res.json(await repository.listMembers(req.params.id));
});

workspaceRoutes.post("/workspaces/:id/members", requireRole("owner"), async (req, res) => {
  await repository.addMember(req.params.id, req.body.userId);
  res.status(201).end();
});

workspaceRoutes.delete("/workspaces/:id/members/:userId", async (req, res) => {
  await repository.removeMember(req.params.id, req.params.userId);
  res.status(204).end();
});
