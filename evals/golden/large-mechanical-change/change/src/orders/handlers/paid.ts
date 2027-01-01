import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersPaid(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.paid", entityId: event.entityId, at: event.occurredAt });
}
