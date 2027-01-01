import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingArrived(event: DomainEvent): Promise<void> {
  await audit.log("shipping.arrived", event.entityId);
}
