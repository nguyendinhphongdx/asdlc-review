import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersSplit(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.split", entityId: event.entityId, at: event.occurredAt });
}
