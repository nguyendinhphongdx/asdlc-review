import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersCreated(event: DomainEvent): Promise<void> {
  await audit.log("orders.created", event.entityId);
}
