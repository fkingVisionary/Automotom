import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import { Secret } from "./index.js";

const VALUE = "s3cr3t-value-that-must-never-leak";

// Deliberately defeats the type system to exercise the runtime conversions
// that the lint rules (restrict-template-expressions, restrict-plus-operands)
// otherwise prevent at compile time.
function asUntyped(secret: Secret): string {
  return secret as unknown as string;
}

describe("Secret", () => {
  it("returns the wrapped value only through reveal()", () => {
    expect(new Secret(VALUE).reveal()).toBe(VALUE);
  });

  it("supports non-string values", () => {
    const secret = new Secret({ apiKey: VALUE });
    expect(secret.reveal()).toEqual({ apiKey: VALUE });
    expect(JSON.stringify(secret)).not.toContain(VALUE);
  });

  const renderings: readonly (readonly [string, (secret: Secret) => string])[] = [
    ["String()", (secret) => String(secret)],
    ["template literal", (secret) => `value: ${asUntyped(secret)}`],
    ["string concatenation", (secret) => "value: " + asUntyped(secret)],
    ["Array#join", (secret) => [secret].join(",")],
    ["JSON.stringify", (secret) => JSON.stringify({ nested: { secret } })],
    ["util.inspect (console.log)", (secret) => inspect({ nested: { secret } }, { depth: null })],
    [
      "util.inspect without custom inspection",
      (secret) => inspect(secret, { customInspect: false, showHidden: true, depth: null }),
    ],
    ["Object.entries", (secret) => JSON.stringify(Object.entries(secret))],
    [
      "copying own properties",
      (secret) => inspect(Object.assign({}, secret), { customInspect: false }),
    ],
    ["structuredClone", (secret) => inspect(structuredClone(secret), { customInspect: false })],
    [
      "Error message and cause",
      (secret) => inspect(new Error(`failed: ${String(secret)}`, { cause: secret })),
    ],
  ];

  it.each(renderings)("does not expose the value via %s", (_name, render) => {
    const output = render(new Secret(VALUE));
    expect(output).not.toContain(VALUE);
  });

  it("renders as [REDACTED]", () => {
    const secret = new Secret(VALUE);
    expect(String(secret)).toBe("[REDACTED]");
    expect(JSON.stringify(secret)).toBe('"[REDACTED]"');
    expect(inspect(secret)).toBe("Secret([REDACTED])");
  });

  it("is frozen so the value cannot be attached to it later", () => {
    const secret = new Secret(VALUE);
    expect(Object.isFrozen(secret)).toBe(true);
    expect(() => {
      Object.defineProperty(secret, "value", { value: VALUE, enumerable: true });
    }).toThrow(TypeError);
  });
});
