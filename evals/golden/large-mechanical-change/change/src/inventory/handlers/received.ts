import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryReceived(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.received", entityId: event.entityId, at: event.occurredAt });
}
