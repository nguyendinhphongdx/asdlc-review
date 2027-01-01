import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersRefunded(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.refunded", entityId: event.entityId, at: event.occurredAt });
}
