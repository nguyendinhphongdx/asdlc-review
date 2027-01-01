import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersInvited(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.invited", entityId: event.entityId, at: event.occurredAt });
}
