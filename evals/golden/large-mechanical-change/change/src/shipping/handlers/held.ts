import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingHeld(event: DomainEvent): Promise<void> {
  await audit.record({ type: "shipping.held", entityId: event.entityId, at: event.occurredAt });
}
