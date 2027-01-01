import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryCounted(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.counted", entityId: event.entityId, at: event.occurredAt });
}
