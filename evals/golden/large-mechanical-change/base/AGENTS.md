# Event handlers
- One handler per event in `src/<module>/handlers/`. A handler records the event in the audit log, nothing else.
- Modules under `src/` never import each other. Cross-module reactions go through `src/bus.ts`.
- `audit.record` is async and MUST be awaited: the queue acknowledges the event when the handler resolves.
