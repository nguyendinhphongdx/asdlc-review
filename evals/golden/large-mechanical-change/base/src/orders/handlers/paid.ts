import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersPaid(event: DomainEvent): Promise<void> {
  await audit.log("orders.paid", event.entityId);
}
