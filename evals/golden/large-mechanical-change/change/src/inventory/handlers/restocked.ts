import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryRestocked(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.restocked", entityId: event.entityId, at: event.occurredAt });
}
