import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingFound(event: DomainEvent): Promise<void> {
  await audit.log("shipping.found", event.entityId);
}
