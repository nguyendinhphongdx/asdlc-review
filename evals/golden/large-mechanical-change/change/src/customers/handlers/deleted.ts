import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersDeleted(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.deleted", entityId: event.entityId, at: event.occurredAt });
}
