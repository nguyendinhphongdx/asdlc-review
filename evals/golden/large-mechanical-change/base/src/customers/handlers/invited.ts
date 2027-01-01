import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersInvited(event: DomainEvent): Promise<void> {
  await audit.log("customers.invited", event.entityId);
}
