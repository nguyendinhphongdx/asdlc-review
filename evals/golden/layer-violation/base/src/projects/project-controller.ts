import type { Request, Response } from "express";
import { projectService } from "./project-service";

export const projectController = {
  async list(_req: Request, res: Response) {
    res.json(await projectService.list());
  },
  async rename(req: Request, res: Response) {
    res.json(await projectService.rename(req.params.id!, String(req.body.name)));
  },
};
