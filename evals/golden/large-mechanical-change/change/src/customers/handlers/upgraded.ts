import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersUpgraded(event: DomainEvent): Promise<void> {
  await audit.record({ type: "customers.upgraded", entityId: event.entityId, at: event.occurredAt });
}
