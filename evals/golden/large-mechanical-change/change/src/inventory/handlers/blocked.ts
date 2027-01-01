import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryBlocked(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.blocked", entityId: event.entityId, at: event.occurredAt });
}
