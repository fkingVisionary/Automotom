import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parse } from "./parse.js";

// parse() is how the bundle validates everything it is given: answers from
// the API and what the supervisor types. It gives a value or `undefined` and
// leaves nothing to catch. The schemas here are created after the module is
// loaded, as the application's are after its first import.

const personSchema = z.object({
  name: z.string().trim().min(1),
  age: z.number().int().optional(),
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parse", () => {
  it("gives the value as the schema reads it, without what the schema does not declare", () => {
    const given = { name: "  Ada  ", age: 36, passwordHash: "undeclared" };

    const parsed = parse(personSchema, given);

    expect(parsed).toStrictEqual({ name: "Ada", age: 36 });
    expect(given).toStrictEqual({ name: "  Ada  ", age: 36, passwordHash: "undeclared" });
  });

  it.each<readonly [string, z.ZodType, unknown]>([
    ["zero", z.number(), 0],
    ["an empty text", z.string(), ""],
    ["null", z.null(), null],
  ])("gives %s when that is what the schema describes", (_case, schema, value) => {
    expect(parse(schema, value)).toBe(value);
  });

  it.each<readonly [string, () => unknown]>([
    ["a field of the wrong type", () => ({ name: 42 })],
    ["a missing field", () => ({ age: 36 })],
    ["a field the schema refuses", () => ({ name: "   " })],
    ["nothing", () => undefined],
    ["null", () => null],
    [
      "an object with a property that throws when it is read",
      () => ({
        get name(): string {
          throw new Error("The property was read.");
        },
      }),
    ],
  ])("gives undefined for %s, without throwing", (_case, value) => {
    expect(parse(personSchema, value())).toBeUndefined();
  });
});

describe("Zod in the bundle", () => {
  it("is told not to compile schemas when parse is imported, and then compiles none", () => {
    const toldNotToCompile = z.config().jitless;
    let compilations = 0;
    // In place of `Function`: what a browser does under a policy without 'unsafe-eval'.
    function refuseToCompile(): never {
      compilations += 1;
      throw new EvalError("Refused to evaluate a string as JavaScript.");
    }
    vi.stubGlobal("Function", refuseToCompile);

    const schema = z.object({
      name: z.string(),
      roles: z.array(z.object({ role: z.enum(["supervisor"]) })),
    });
    const parsed = parse(schema, { name: "Ada", roles: [{ role: "supervisor" }] });
    const refused = parse(schema, { name: "Ada", roles: [{ role: "agent" }] });
    vi.unstubAllGlobals();

    expect(toldNotToCompile).toBe(true);
    expect(parsed).toStrictEqual({ name: "Ada", roles: [{ role: "supervisor" }] });
    expect(refused).toBeUndefined();
    expect(compilations).toBe(0);
  });
});
