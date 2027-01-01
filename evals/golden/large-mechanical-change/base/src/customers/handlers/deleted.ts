import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersDeleted(event: DomainEvent): Promise<void> {
  await audit.log("customers.deleted", event.entityId);
}
