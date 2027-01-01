import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersContacted(event: DomainEvent): Promise<void> {
  await audit.log("customers.contacted", event.entityId);
}
