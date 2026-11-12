import { describe, expect, it } from "vitest";

import { initials } from "./initials.js";

describe("initials", () => {
  it("takes the first letter of the first word and of the last", () => {
    expect(initials("Ada Supervisor")).toBe("AS");
    expect(initials("Grace Brewster Murray Hopper")).toBe("GH");
  });

  it("gives one letter for a name of one word", () => {
    expect(initials("Ada")).toBe("A");
  });

  it("writes them as capitals", () => {
    expect(initials("ada lovelace")).toBe("AL");
  });

  it("ignores space around and between the words", () => {
    expect(initials("  Ada   Lovelace ")).toBe("AL");
  });

  it("takes whole letters, not halves of them, from names outside the Latin alphabet", () => {
    expect(initials("Åsa Öberg")).toBe("ÅÖ");
    expect(initials("山田 太郎")).toBe("山太");
    expect(initials("𝒜da 𝒮upervisor")).toBe("𝒜𝒮");
  });

  it("passes over words and characters that are not letters", () => {
    expect(initials("Ada (she) Lovelace-King")).toBe("AL");
    expect(initials("— Ada")).toBe("A");
    expect(initials("42")).toBe("");
    expect(initials("")).toBe("");
  });
});
