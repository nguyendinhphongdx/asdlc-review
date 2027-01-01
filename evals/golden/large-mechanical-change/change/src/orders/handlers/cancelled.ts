import { audit } from "../../audit";
import type { DomainEvent } from "../../event";
import { stockRepository } from "../../inventory/stock-repository";

export async function onOrdersCancelled(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.cancelled", entityId: event.entityId, at: event.occurredAt });
  await stockRepository.releaseForOrder(event.entityId);
}
