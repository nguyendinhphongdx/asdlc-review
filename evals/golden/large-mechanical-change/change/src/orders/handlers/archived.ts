import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersArchived(event: DomainEvent): Promise<void> {
  await audit.record({ type: "orders.archived", entityId: event.entityId, at: event.occurredAt });
}
