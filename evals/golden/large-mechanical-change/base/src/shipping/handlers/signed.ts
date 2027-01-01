import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingSigned(event: DomainEvent): Promise<void> {
  await audit.log("shipping.signed", event.entityId);
}
