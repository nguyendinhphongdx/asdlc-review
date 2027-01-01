import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersDowngraded(event: DomainEvent): Promise<void> {
  await audit.log("customers.downgraded", event.entityId);
}
