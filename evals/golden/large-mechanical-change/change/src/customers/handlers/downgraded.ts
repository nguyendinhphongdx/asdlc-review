import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersDowngraded(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.downgraded", entityId: event.entityId, at: event.occurredAt });
}
