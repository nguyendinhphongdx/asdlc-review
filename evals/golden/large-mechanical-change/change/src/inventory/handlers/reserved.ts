import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryReserved(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.reserved", entityId: event.entityId, at: event.occurredAt });
}
