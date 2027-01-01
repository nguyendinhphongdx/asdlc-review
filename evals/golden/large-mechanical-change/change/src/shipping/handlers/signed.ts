import { audit } from "../../audit";
import type { DomainEvent } from "../../event";

export async function onShippingSigned(event: DomainEvent): Promise<void> {
  await audit.record({ type: "shipping.signed", entityId: event.entityId, at: event.occurredAt });
}
