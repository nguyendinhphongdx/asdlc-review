import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingRerouted(event: DomainEvent): Promise<void> {
  await audit.log("shipping.rerouted", event.entityId);
}
