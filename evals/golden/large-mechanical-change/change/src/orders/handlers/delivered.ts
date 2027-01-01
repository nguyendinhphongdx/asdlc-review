import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersDelivered(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.delivered", entityId: event.entityId, at: event.occurredAt });
}
