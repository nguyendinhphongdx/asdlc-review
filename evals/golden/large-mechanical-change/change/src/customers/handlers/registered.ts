import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersRegistered(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.registered", entityId: event.entityId, at: event.occurredAt });
}
