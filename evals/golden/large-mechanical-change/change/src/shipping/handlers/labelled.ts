import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingLabelled(event: DomainEvent): Promise<void> {
  await audit.record({ type: "shipping.labelled", entityId: event.entityId, at: event.occurredAt });
}
