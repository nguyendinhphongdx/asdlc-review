import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryMoved(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.moved", entityId: event.entityId, at: event.occurredAt });
}
