import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersSplit(event: DomainEvent): Promise<void> {
  await audit.log("orders.split", event.entityId);
}
