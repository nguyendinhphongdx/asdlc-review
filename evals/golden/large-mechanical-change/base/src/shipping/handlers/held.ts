import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingHeld(event: DomainEvent): Promise<void> {
  await audit.log("shipping.held", event.entityId);
}
