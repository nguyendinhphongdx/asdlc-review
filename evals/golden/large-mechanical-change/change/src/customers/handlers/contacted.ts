import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersContacted(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.contacted", entityId: event.entityId, at: event.occurredAt });
}
