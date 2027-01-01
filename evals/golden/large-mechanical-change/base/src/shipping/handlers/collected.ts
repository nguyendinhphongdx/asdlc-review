import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingCollected(event: DomainEvent): Promise<void> {
  await audit.log("shipping.collected", event.entityId);
}
