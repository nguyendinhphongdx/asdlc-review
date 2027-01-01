import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersDelayed(event: DomainEvent): Promise<void> {
  await audit.log("orders.delayed", event.entityId);
}
