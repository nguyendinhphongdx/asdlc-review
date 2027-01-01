import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersCreated(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.created", entityId: event.entityId, at: event.occurredAt });
}
