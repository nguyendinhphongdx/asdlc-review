import { Router } from "express";
import { requireMember } from "../auth";
import { projectController } from "./project-controller";

export const projectRoutes = Router();
projectRoutes.get("/projects", requireMember, projectController.list);
projectRoutes.patch("/projects/:id", requireMember, projectController.rename);
projectRoutes.post("/projects/:id/archive", requireMember, projectController.archive);
