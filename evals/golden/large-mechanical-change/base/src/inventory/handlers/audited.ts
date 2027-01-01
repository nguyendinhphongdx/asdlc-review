import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryAudited(event: DomainEvent): Promise<void> {
  await audit.log("inventory.audited", event.entityId);
}
