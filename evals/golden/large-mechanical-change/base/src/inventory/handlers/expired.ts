import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryExpired(event: DomainEvent): Promise<void> {
  await audit.log("inventory.expired", event.entityId);
}
