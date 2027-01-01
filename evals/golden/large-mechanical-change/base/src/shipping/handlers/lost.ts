import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingLost(event: DomainEvent): Promise<void> {
  await audit.log("shipping.lost", event.entityId);
}
