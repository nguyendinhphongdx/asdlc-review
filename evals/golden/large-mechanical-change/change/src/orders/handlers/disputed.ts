import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersDisputed(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.disputed", entityId: event.entityId, at: event.occurredAt });
}
