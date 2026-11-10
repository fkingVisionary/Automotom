import { defineEnv } from "@ecosystem/config";
import { z } from "zod";

/**
 * Database configuration. Only trusted control-plane processes (the API,
 * orchestrator, scheduler and the migration and seed scripts) compose this
 * spec. Agent hosts, agent runtimes and adapters never receive database
 * credentials, and `pnpm check:boundaries` prevents them from importing this
 * package at all.
 */
export const databaseEnv = defineEnv({
  DATABASE_URL: {
    schema: z.url({ protocol: /^postgres(?:ql)?$/ }).refine(
      (value) => {
        const url = new URL(value);
        return url.hostname !== "" && url.pathname.length > 1;
      },
      { error: "must include a host and a database name" },
    ),
    secret: true,
    description:
      "PostgreSQL connection URL: postgres://USER:PASSWORD@HOST:PORT/DATABASE. Add sslmode=verify-full for servers reached over a network you do not control.",
    example: "postgres://ecosystem:ecosystem@localhost:5432/ecosystem",
  },
});
