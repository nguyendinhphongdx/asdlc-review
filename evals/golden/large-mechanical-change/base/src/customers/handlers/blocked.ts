import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersBlocked(event: DomainEvent): Promise<void> {
  await audit.log("customers.blocked", event.entityId);
}
