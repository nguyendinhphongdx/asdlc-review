import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersMerged(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.merged", entityId: event.entityId, at: event.occurredAt });
}
