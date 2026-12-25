import type { Db } from "../../../kernel/db.js";
import type { PlanContent } from "../domain/plan.js";

export interface StoredPlan extends PlanContent { id: string; createdAt: Date; basedOnMrs: number; model: string | null; costUsd: number | null }

export class PlanRepository {
  constructor(private readonly db: Db) {}
  async list(memberId: string): Promise<StoredPlan[]> {
    const rows = await this.db.memberPlan.findMany({ where: { memberId }, orderBy: { createdAt: "desc" }, take: 12 });
    return rows.map((r) => ({ ...({ insights: [], ...JSON.parse(r.content) } as PlanContent), id: r.id, createdAt: r.createdAt, basedOnMrs: r.basedOnMrs, model: r.model, costUsd: r.costUsd }));
  }
  async create(memberId: string, content: PlanContent, meta: { createdAt: Date; basedOnMrs: number; model: string | null; costUsd: number | null }): Promise<void> {
    await this.db.memberPlan.create({ data: { memberId, content: JSON.stringify(content), ...meta } });
  }
  async remove(id: string): Promise<void> {
    await this.db.memberPlan.deleteMany({ where: { id } });
  }
}
