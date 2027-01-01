import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingDeparted(event: DomainEvent): Promise<void> {
  await audit.record({ type: "shipping.departed", entityId: event.entityId, at: event.occurredAt });
}
