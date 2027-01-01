import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersDelayed(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.delayed", entityId: event.entityId, at: event.occurredAt });
}
