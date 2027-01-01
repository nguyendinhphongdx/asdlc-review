import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryBlocked(event: DomainEvent): Promise<void> {
  await audit.log("inventory.blocked", event.entityId);
}
