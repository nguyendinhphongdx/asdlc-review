import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersReturned(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.returned", entityId: event.entityId, at: event.occurredAt });
}
