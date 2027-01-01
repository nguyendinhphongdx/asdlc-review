import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryDamaged(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.damaged", entityId: event.entityId, at: event.occurredAt });
}
