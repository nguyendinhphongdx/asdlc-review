import { expect, it } from "vitest";
import { activeUser } from "./session";

const session = { userId: "ann", expiresAt: 1000 };

it("returns the user before expiry", () => expect(activeUser(session, 999)).toBe("ann"));
it("returns nothing from the moment of expiry", () => expect(activeUser(session, 1000)).toBeNull());
