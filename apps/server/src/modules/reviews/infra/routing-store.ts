import type { RoutingDto } from "@mrd/contracts";
import type { Db } from "../../../kernel/db.js";
import { parse } from "./mappers.js";

/** Phân luồng lưu cùng lượt review và phản hồi của người dùng về nó. */
export class RoutingStore {
  constructor(private db: Db) {}

  async setWrong(runId: string, wrong: boolean): Promise<boolean> {
    return (await this.db.reviewRun.updateMany({ where: { id: runId, routing: { not: null } }, data: { routingWrong: wrong } })).count > 0;
  }

  async rows(repositoryId: string, from: Date): Promise<{ mrId: string; routing: RoutingDto | null; wrong: boolean }[]> {
    const rows = await this.db.reviewRun.findMany({
      where: { status: "succeeded", createdAt: { gte: from }, routing: { not: null }, mergeRequest: { repositoryId } }, orderBy: { createdAt: "desc" },
      select: { mergeRequestId: true, routing: true, routingWrong: true }, distinct: ["mergeRequestId"],
    });
    return rows.map((r) => ({ mrId: r.mergeRequestId, routing: parse<RoutingDto | null>(r.routing, null), wrong: r.routingWrong }));
  }
}
