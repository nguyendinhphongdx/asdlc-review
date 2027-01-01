import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryReleased(event: DomainEvent): Promise<void> {
  await audit.log("inventory.released", event.entityId);
}
