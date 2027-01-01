import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersReturned(event: DomainEvent): Promise<void> {
  await audit.log("orders.returned", event.entityId);
}
