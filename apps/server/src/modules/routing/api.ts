import type { RoutingDto, RoutingPolicy } from "@mrd/contracts";
import { decide } from "./domain/decide.js";
import type { RoutingFacts } from "./domain/facts.js";

export interface RoutingApi {
  /** Xếp luồng cho một lượt review (hàm thuần, đồng bộ). Không thực hiện hành động nào. */
  decide(facts: RoutingFacts, policy: RoutingPolicy, framework: { id: string; version: string }): RoutingDto;
}

export const createRoutingModule = (): RoutingApi => ({ decide });
