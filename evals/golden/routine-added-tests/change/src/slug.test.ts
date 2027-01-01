import { expect, it } from "vitest";
import { slugify } from "./slug";

it("joins words with dashes", () => expect(slugify("Hello  World")).toBe("hello-world"));
it("drops punctuation at the edges", () => expect(slugify("(draft) Notes!")).toBe("draft-notes"));
it("returns an empty string when nothing is usable", () => expect(slugify("!!!")).toBe(""));
