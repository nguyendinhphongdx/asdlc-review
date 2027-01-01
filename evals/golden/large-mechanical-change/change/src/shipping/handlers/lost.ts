import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingLost(event: DomainEvent): Promise<void> {
  audit.record({ type: "shipping.lost", entityId: event.entityId, at: event.occurredAt });
}
