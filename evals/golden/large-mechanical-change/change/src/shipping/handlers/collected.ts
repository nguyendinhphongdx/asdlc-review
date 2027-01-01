import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingCollected(event: DomainEvent): Promise<void> {
  await audit.record({ type: "shipping.collected", entityId: event.entityId, at: event.occurredAt });
}
