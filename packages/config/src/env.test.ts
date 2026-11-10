import { inspect } from "node:util";

import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";

import { ConfigError, Secret, defineEnv, loadConfig, type ConfigIssue } from "./index.js";

const TOKEN = "tok_live_51HyperSensitiveTokenValue0123456789";

const spec = defineEnv({
  SERVICE_NAME: {
    schema: z.string().min(1),
    description: "Name used to identify this service in logs.",
    example: "api",
  },
  PORT: {
    schema: z.coerce.number().int().min(1).max(65535),
    description: "TCP port the service listens on (1-65535).",
    example: "3000",
  },
  FEATURE_ENABLED: {
    schema: z.stringbool().default(false),
    description: "Enables the feature: true or false. Defaults to false.",
  },
  API_TOKEN: {
    schema: z.string().min(32),
    secret: true,
    description: "Token for the upstream API, at least 32 characters.",
  },
});

const validSource = {
  SERVICE_NAME: "api",
  PORT: "3000",
  API_TOKEN: TOKEN,
} as const;

function captureConfigError(run: () => unknown): ConfigError {
  try {
    run();
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected a ConfigError to be thrown");
}

/** Every way a ConfigError could plausibly be rendered by a process, logger or crash handler. */
function renderings(error: ConfigError): string[] {
  return [
    error.message,
    String(error),
    error.stack ?? "",
    inspect(error, { depth: null, showHidden: true }),
    JSON.stringify(error),
    JSON.stringify(error.issues),
  ];
}

describe("loadConfig", () => {
  it("returns typed, converted values", () => {
    const config = loadConfig(spec, validSource);

    expect(config.SERVICE_NAME).toBe("api");
    expect(config.PORT).toBe(3000);
    expect(config.FEATURE_ENABLED).toBe(false);
    expect(config.API_TOKEN).toBeInstanceOf(Secret);
    expect(config.API_TOKEN.reveal()).toBe(TOKEN);

    expectTypeOf(config.SERVICE_NAME).toEqualTypeOf<string>();
    expectTypeOf(config.PORT).toEqualTypeOf<number>();
    expectTypeOf(config.FEATURE_ENABLED).toEqualTypeOf<boolean>();
    expectTypeOf(config.API_TOKEN).toEqualTypeOf<Secret>();
  });

  it("parses booleans by meaning, so the string false is false", () => {
    expect(loadConfig(spec, { ...validSource, FEATURE_ENABLED: "false" }).FEATURE_ENABLED).toBe(
      false,
    );
    expect(loadConfig(spec, { ...validSource, FEATURE_ENABLED: "true" }).FEATURE_ENABLED).toBe(
      true,
    );
  });

  it("returns an immutable configuration", () => {
    const config = loadConfig(spec, validSource);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("only includes declared variables", () => {
    const config = loadConfig(spec, { ...validSource, UNRELATED: "x", PATH: "/usr/bin" });
    expect(Object.keys(config).sort()).toEqual(
      ["API_TOKEN", "FEATURE_ENABLED", "PORT", "SERVICE_NAME"].sort(),
    );
  });

  it("never serialises secret values", () => {
    const config = loadConfig(spec, validSource);
    expect(JSON.stringify(config)).not.toContain(TOKEN);
    expect(inspect(config, { depth: null })).not.toContain(TOKEN);
  });

  it("treats empty and whitespace-only values as unset", () => {
    const error = captureConfigError(() =>
      loadConfig(spec, { ...validSource, SERVICE_NAME: "", PORT: "   " }),
    );
    expect(error.issues.map((issue) => [issue.variable, issue.problem])).toEqual([
      ["SERVICE_NAME", "is not set"],
      ["PORT", "is not set"],
    ]);
  });

  it("fails fast with every problem reported at once, in declaration order", () => {
    const error = captureConfigError(() =>
      loadConfig(spec, { PORT: "70000", API_TOKEN: "too-short", FEATURE_ENABLED: "maybe" }),
    );

    expect(error).toBeInstanceOf(ConfigError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ConfigError");
    expect(error.issues.map((issue) => issue.variable)).toEqual([
      "SERVICE_NAME",
      "PORT",
      "FEATURE_ENABLED",
      "API_TOKEN",
    ]);
    expect(error.message).toMatch(/^Invalid environment configuration \(4 problems\):/);
  });

  it("produces actionable messages: variable, problem and expected format", () => {
    const error = captureConfigError(() =>
      loadConfig(spec, { ...validSource, SERVICE_NAME: undefined, PORT: "70000" }),
    );

    const [missing, invalid] = error.issues;
    expect(error.issues).toHaveLength(2);
    expect(missing).toEqual<ConfigIssue>({
      variable: "SERVICE_NAME",
      problem: "is not set",
      expected: "Name used to identify this service in logs. Example: api",
    });
    expect(invalid?.variable).toBe("PORT");
    expect(invalid?.problem).toMatch(/^is invalid: Too big: expected number to be <=65535/);
    expect(invalid?.expected).toBe("TCP port the service listens on (1-65535). Example: 3000");
    expect(error.message).toContain("  - SERVICE_NAME is not set.");
    expect(error.message).toContain("    Expected: Name used to identify this service in logs.");
    expect(error.message).toContain("see .env.example");
  });

  it("never includes the value of an invalid secret in the error", () => {
    const leakedCandidate = "sk_short_but_still_secret";
    const error = captureConfigError(() =>
      loadConfig(spec, { ...validSource, API_TOKEN: leakedCandidate }),
    );

    expect(error.issues[0]?.variable).toBe("API_TOKEN");
    for (const output of renderings(error)) {
      expect(output).not.toContain(leakedCandidate);
    }
  });

  it("never includes valid secret values from the same environment in the error", () => {
    const error = captureConfigError(() =>
      loadConfig(spec, { ...validSource, SERVICE_NAME: undefined }),
    );
    for (const output of renderings(error)) {
      expect(output).not.toContain(TOKEN);
    }
  });

  it("withholds validator details that would echo the value", () => {
    const echoing = defineEnv({
      REGION: {
        schema: z.string().refine((value) => value.startsWith("eu-"), {
          error: (issue) => `region ${String(issue.input)} is not allowed`,
        }),
        description: "Deployment region; must start with eu-.",
      },
    });
    const value = "us-east-1-private-endpoint";
    const error = captureConfigError(() => loadConfig(echoing, { REGION: value }));

    expect(error.issues[0]?.problem).toBe("has an invalid value");
    for (const output of renderings(error)) {
      expect(output).not.toContain(value);
    }
  });

  it("does not echo values for non-secret variables either", () => {
    const value = "verbose-mode-please";
    const enumSpec = defineEnv({
      MODE: { schema: z.enum(["fast", "safe"]), description: "Mode: fast or safe." },
    });
    const error = captureConfigError(() => loadConfig(enumSpec, { MODE: value }));

    expect(error.issues[0]?.problem).toMatch(/^is invalid: Invalid option/);
    for (const output of renderings(error)) {
      expect(output).not.toContain(value);
    }
  });
});

describe("defineEnv", () => {
  it.each(["lowercase", "Mixed_Case", "1STARTS_WITH_DIGIT", "HAS-DASH", "HAS SPACE", ""])(
    "rejects the variable name %j",
    (name) => {
      expect(() =>
        defineEnv({ [name]: { schema: z.string(), description: "Something." } }),
      ).toThrow(/UPPER_SNAKE_CASE/);
    },
  );

  it("requires a description so errors stay actionable", () => {
    expect(() => defineEnv({ EMPTY: { schema: z.string(), description: "   " } })).toThrow(
      /must have a description/,
    );
  });

  it("returns a frozen specification", () => {
    expect(Object.isFrozen(spec)).toBe(true);
  });
});
