import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryUnblocked(event: DomainEvent): Promise<void> {
  await audit.log("inventory.unblocked", event.entityId);
}
