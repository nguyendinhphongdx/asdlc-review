import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onCustomersUpgraded(event: DomainEvent): Promise<void> {
  await audit.log("customers.upgraded", event.entityId);
}
