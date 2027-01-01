import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersTagged(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.tagged", entityId: event.entityId, at: event.occurredAt });
}
