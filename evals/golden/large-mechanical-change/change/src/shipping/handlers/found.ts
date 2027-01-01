import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingFound(event: DomainEvent): Promise<void> {
  await audit.record({ type: "shipping.found", entityId: event.entityId, at: event.occurredAt });
}
