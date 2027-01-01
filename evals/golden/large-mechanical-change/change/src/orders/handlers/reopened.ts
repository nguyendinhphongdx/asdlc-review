import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersReopened(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.reopened", entityId: event.entityId, at: event.occurredAt });
}
