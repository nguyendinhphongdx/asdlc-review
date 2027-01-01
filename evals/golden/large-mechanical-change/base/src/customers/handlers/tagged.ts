import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersTagged(event: DomainEvent): Promise<void> {
  await audit.log("customers.tagged", event.entityId);
}
