import type { FastifyInstance } from "fastify";
import type { CoachingApi } from "./api.js";

export function registerCoachingRoutes(app: FastifyInstance, api: CoachingApi) {
  app.get("/api/member-summaries", () => api.summaries());
  app.get<{ Params: { id: string } }>("/api/members/:id/profile", (req) => api.profile(req.params.id));
  app.post<{ Params: { id: string } }>("/api/members/:id/plans", (req) => api.createPlan(req.params.id));
  app.delete<{ Params: { id: string } }>("/api/member-plans/:id", async (req, reply) => { await api.removePlan(req.params.id); return reply.status(204).send(); });
}
