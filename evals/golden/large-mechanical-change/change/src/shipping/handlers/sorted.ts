import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingSorted(event: DomainEvent): Promise<void> {
  await audit.record({ type: "shipping.sorted", entityId: event.entityId, at: event.occurredAt });
}
