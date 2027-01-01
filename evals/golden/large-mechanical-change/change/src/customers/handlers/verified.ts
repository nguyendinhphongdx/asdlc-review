import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersVerified(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.verified", entityId: event.entityId, at: event.occurredAt });
}
