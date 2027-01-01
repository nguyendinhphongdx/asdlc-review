import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersMerged(event: DomainEvent): Promise<void> {
  await audit.log("customers.merged", event.entityId);
}
