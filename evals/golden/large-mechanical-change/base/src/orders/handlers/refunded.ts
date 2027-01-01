import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersRefunded(event: DomainEvent): Promise<void> {
  await audit.log("orders.refunded", event.entityId);
}
