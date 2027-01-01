import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryExpired(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.expired", entityId: event.entityId, at: event.occurredAt });
}
