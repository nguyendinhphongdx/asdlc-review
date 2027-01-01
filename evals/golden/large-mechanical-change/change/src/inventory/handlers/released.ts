import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryReleased(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.released", entityId: event.entityId, at: event.occurredAt });
}
