import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onOrdersReopened(event: DomainEvent): Promise<void> {
  await audit.log("orders.reopened", event.entityId);
}
