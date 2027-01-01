import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersShipped(event: DomainEvent): Promise<void> {
  await audit.log("orders.shipped", event.entityId);
}
