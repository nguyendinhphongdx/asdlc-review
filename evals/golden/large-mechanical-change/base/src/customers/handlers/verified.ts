import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersVerified(event: DomainEvent): Promise<void> {
  await audit.log("customers.verified", event.entityId);
}
