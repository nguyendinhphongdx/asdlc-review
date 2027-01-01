import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryCounted(event: DomainEvent): Promise<void> {
  await audit.log("inventory.counted", event.entityId);
}
