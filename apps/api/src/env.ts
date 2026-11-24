import { isIP } from "node:net";
import { isAbsolute } from "node:path";

import { baseEnv, defineEnv } from "@ecosystem/config";
import { databaseEnv } from "@ecosystem/database";
import { z } from "zod";

const port = z
  .string()
  .regex(/^\d{1,5}$/, "must be a whole number")
  .transform(Number)
  .pipe(z.number().int().min(0).max(65_535));

/** A comma-separated list, each entry checked by `entry`. Blank entries are ignored. */
function list(entry: z.ZodType<string, string>) {
  return z
    .string()
    .transform((value) =>
      value
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item !== ""),
    )
    .pipe(z.array(entry));
}

const origin = z.string().refine(
  (value) => {
    try {
      const url = new URL(value);
      return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value;
    } catch {
      return false;
    }
  },
  { error: "each entry must be an origin: scheme, host and optional port, without a path" },
);

const PROXY_RANGES = new Set(["loopback", "linklocal", "uniquelocal"]);

const proxy = z.string().refine(
  (value) => {
    if (PROXY_RANGES.has(value)) {
      return true;
    }
    const [address = "", prefix, ...rest] = value.split("/");
    const version = isIP(address);
    if (version === 0 || rest.length > 0) {
      return false;
    }
    return (
      prefix === undefined ||
      (/^\d{1,3}$/.test(prefix) && Number(prefix) <= (version === 4 ? 32 : 128))
    );
  },
  { error: "each entry must be an IP address, a CIDR subnet, loopback, linklocal or uniquelocal" },
);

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
  API_ALLOWED_ORIGINS: {
    schema: list(origin).default([]),
    description:
      "Comma-separated origins allowed to send state-changing requests from a browser, such as the command centre (scheme, host and port; no path). Default none: browsers can then only read.",
    example: "https://console.example.com,http://localhost:5173",
  },
  API_TRUSTED_PROXIES: {
    schema: list(proxy).default([]),
    description:
      "Comma-separated IP addresses or CIDR subnets (or loopback, linklocal, uniquelocal) of the reverse proxies in front of the API. Only these are believed about the client address (X-Forwarded-For), which sign-in throttling uses. Default none.",
    example: "10.0.0.0/8",
  },
  RESEARCH_RUN_FILE: {
    // Absolute: the API's working directory differs between `pnpm dev`, a
    // filtered start and a container, so a relative path would name different files.
    schema: z
      .string()
      .refine((value) => isAbsolute(value), "must be an absolute path")
      .optional(),
    description:
      "Absolute path of one R-A1 run record (made by `pnpm research:run-agent`) for the research dashboard to show, read again on every request. Default unset: the dashboard shows its fixed mock data set.",
    example: "/srv/automotom/research/r-a1/runs/RA1-0001.json",
  },
});
