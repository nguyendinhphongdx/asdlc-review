import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersDelivered(event: DomainEvent): Promise<void> {
  await audit.log("orders.delivered", event.entityId);
}
