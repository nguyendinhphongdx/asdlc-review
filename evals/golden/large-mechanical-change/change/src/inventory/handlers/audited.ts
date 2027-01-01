import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onInventoryAudited(event: DomainEvent): Promise<void> {
  await audit.record({ type: "inventory.audited", entityId: event.entityId, at: event.occurredAt });
}
