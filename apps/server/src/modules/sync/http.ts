import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { SyncApi } from "./api.js";

export function registerSyncRoutes(app: FastifyInstance, api: SyncApi) {
  app.get<{ Querystring: { refresh?: string } }>("/api/sync", (req) => api.status(req.query.refresh === "1"));
  app.post("/api/sync/connect", (req) => api.connect(z.object({ url: z.string().min(1).max(500), password: z.string().min(8).max(200), machineName: z.string().max(60).optional(), token: z.string().max(300).optional(), branch: z.string().max(100).optional() }).parse(req.body)));
  app.post("/api/sync/disconnect", async () => (await api.disconnect(), { ok: true }));
  app.put("/api/sync/auto-sync", async (req) => (await api.setAutoSync(z.object({ autoSync: z.boolean().optional(), pushEveryMin: z.number().int().min(5).max(1440).optional() }).parse(req.body)), { ok: true }));
  app.post("/api/sync/push", () => api.push());
  app.post("/api/sync/pull", () => api.pull());
  app.post("/api/sync/merge", (req) => api.merge(z.object({ choices: z.record(z.enum(["mine", "theirs"])).default({}) }).parse(req.body ?? {}).choices));
  app.post("/api/sync/restore", (req) => api.restore(z.object({ id: z.string().min(1).max(40) }).parse(req.body).id));
  app.get<{ Params: { id: string } }>("/api/sync/versions/:id/diff", (req) => api.diffVersion(z.string().min(1).max(40).parse(req.params.id)));
  app.post<{ Params: { id: string } }>("/api/sync/versions/:id/export", async (req) => ({ data: await api.exportVersion(z.string().min(1).max(40).parse(req.params.id), z.object({ password: z.string().max(200) }).parse(req.body).password) }));
  app.post("/api/sync/discard", () => api.discard());
  app.get("/api/sync/backups", () => api.backups());
  app.post("/api/sync/backups/restore", (req) => {
    const b = z.object({ name: z.string().max(80), password: z.string().max(200).optional() }).parse(req.body);
    return api.restoreBackup(b.name, b.password);
  });
  app.post("/api/sync/runner", () => api.claimRunner());
  app.post("/api/sync/export", async (req) => ({ data: await api.exportFile(z.object({ password: z.string().max(200) }).parse(req.body).password) }));
  app.post("/api/sync/import", { bodyLimit: 200 * 1024 * 1024 }, (req) => {
    const b = z.object({ data: z.string().min(10), password: z.string().max(200) }).parse(req.body);
    return api.importFile(b.data, b.password);
  });
}
