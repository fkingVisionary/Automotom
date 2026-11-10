# @ecosystem/config

Centralised environment configuration for every Ecosystem process (P0-003).

- **Zod validation** of each variable, with conversion to typed values.
- **Fail fast**: `loadConfig` throws a `ConfigError` listing every missing or invalid variable at once.
- **Safe, actionable errors**: each problem names the variable, says what is wrong and what is expected. Errors never contain configuration values, secret or not.
- **Secrets cannot be logged by accident**: variables marked `secret: true` are delivered as `Secret`, which renders as `[REDACTED]` in strings, JSON, structured logs and `util.inspect`. Call `.reveal()` only at the point of use.

The package is platform-neutral (its build has no Node.js types). The command centre does not use it: a browser bundle is configuration-free and may depend on `@ecosystem/contracts` only (see `apps/README.md`).

## Usage

Each process declares only the variables it needs and loads them once, at startup:

```ts
import { baseEnv, defineEnv, loadConfig } from "@ecosystem/config";
import { z } from "zod";

const apiEnv = defineEnv({
  ...baseEnv,
  API_PORT: {
    schema: z.coerce.number().int().min(1).max(65535),
    description: "TCP port the API listens on (1-65535).",
    example: "3000",
  },
  SESSION_SECRET: {
    schema: z.string().min(32),
    secret: true,
    description: "Session signing key, at least 32 random characters.",
  },
});

// Throws ConfigError (and the process exits) if the environment is invalid.
const config = loadConfig(apiEnv, process.env);
config.API_PORT; // number
config.SESSION_SECRET; // Secret<string>
```

## Rules

- Read `process.env` only in a process entry point, through `loadConfig`. Everywhere else, receive the typed config as a parameter. ESLint enforces this (`no-restricted-properties`).
- Give every variable a description that states the accepted format; it is what an operator sees when startup fails.
- Mark every credential, token, key and connection string that embeds a password as `secret: true`.
- An `example` is documentation, never a real credential.
- Parse booleans with `z.stringbool()`, never `z.coerce.boolean()` (which turns `"false"` into `true`).
- Document every variable in the repository's `.env.example`.
