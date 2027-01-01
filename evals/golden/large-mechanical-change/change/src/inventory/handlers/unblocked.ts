import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryUnblocked(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.unblocked", entityId: event.entityId, at: event.occurredAt });
}
