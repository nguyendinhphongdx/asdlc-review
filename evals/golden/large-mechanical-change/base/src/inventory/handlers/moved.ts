import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryMoved(event: DomainEvent): Promise<void> {
  await audit.log("inventory.moved", event.entityId);
}
