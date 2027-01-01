import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingSorted(event: DomainEvent): Promise<void> {
  await audit.log("shipping.sorted", event.entityId);
}
