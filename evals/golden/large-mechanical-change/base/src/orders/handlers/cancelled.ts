import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersCancelled(event: DomainEvent): Promise<void> {
  await audit.log("orders.cancelled", event.entityId);
}
