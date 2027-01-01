import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingRerouted(event: DomainEvent): Promise<void> {
  await audit.record({ type: "shipping.rerouted", entityId: event.entityId, at: event.occurredAt });
}
