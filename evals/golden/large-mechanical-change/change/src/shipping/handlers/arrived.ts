import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingArrived(event: DomainEvent): Promise<void> {
  await audit.record({ type: "shipping.arrived", entityId: event.entityId, at: event.occurredAt });
}
