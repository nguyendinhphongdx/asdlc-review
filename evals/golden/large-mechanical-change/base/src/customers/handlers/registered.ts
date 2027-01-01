import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersRegistered(event: DomainEvent): Promise<void> {
  await audit.log("customers.registered", event.entityId);
}
