import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersUpdated(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.updated", entityId: event.entityId, at: event.occurredAt });
}
