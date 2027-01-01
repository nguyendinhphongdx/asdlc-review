import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingDeparted(event: DomainEvent): Promise<void> {
  await audit.log("shipping.departed", event.entityId);
}
