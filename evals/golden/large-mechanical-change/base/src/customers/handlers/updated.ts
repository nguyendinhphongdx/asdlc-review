import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersUpdated(event: DomainEvent): Promise<void> {
  await audit.log("customers.updated", event.entityId);
}
