import type { Request, Response } from "express";
import { prisma } from "../prisma";
import { projectService } from "./project-service";

export const projectController = {
  async list(_req: Request, res: Response) {
    res.json(await projectService.list());
  },
  async rename(req: Request, res: Response) {
    res.json(await projectService.rename(req.params.id!, String(req.body.name)));
  },
  async archive(req: Request, res: Response) {
    const id = req.params.id!;
    const open = await prisma.task.count({ where: { projectId: id, done: false } });
    if (open > 0) return res.status(409).json({ error: "Project has open tasks" });
    return res.json(await prisma.project.update({ where: { id }, data: { archivedAt: new Date() } }));
  },
};
