import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersDisputed(event: DomainEvent): Promise<void> {
  await audit.log("orders.disputed", event.entityId);
}
