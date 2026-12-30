export { createIdentityModule } from "./api.js";
export type { IdentityApi, IdentityDeps } from "./api.js";
export type { MemberDto, MemberInput, IdentityRef } from "./domain/types.js";
export { registerIdentityRoutes } from "./http.js";
export { IDENTITY_SYNC } from "./sync.js";
