import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingLabelled(event: DomainEvent): Promise<void> {
  await audit.log("shipping.labelled", event.entityId);
}
