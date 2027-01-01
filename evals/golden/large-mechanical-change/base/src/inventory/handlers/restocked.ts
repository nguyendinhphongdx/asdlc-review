import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryRestocked(event: DomainEvent): Promise<void> {
  await audit.log("inventory.restocked", event.entityId);
}
