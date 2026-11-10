import { baseEnv, defineEnv } from "@ecosystem/config";
import { databaseEnv } from "@ecosystem/database";
import { z } from "zod";

const port = z
  .string()
  .regex(/^\d{1,5}$/, "must be a whole number")
  .transform(Number)
  .pipe(z.number().int().min(0).max(65_535));

/** Everything the API process reads from its environment (in main.ts only). */
export const apiEnv = defineEnv({
  ...baseEnv,
  ...databaseEnv,
  API_HOST: {
    schema: z.string().regex(/^\S+$/, "must not contain whitespace").default("127.0.0.1"),
    description:
      "Address the API listens on. Default 127.0.0.1 (this machine only); containers and cloud deployments set 0.0.0.0 or ::.",
    example: "127.0.0.1",
  },
  API_PORT: {
    schema: port.default(3000),
    description: "TCP port the API listens on (0-65535; 0 picks a free port). Default 3000.",
    example: "3000",
  },
});
