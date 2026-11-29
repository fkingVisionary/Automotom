import type {
  SourceFetch,
  SourceProvider,
  SourceRequest,
  SourceResponse,
} from "@ecosystem/contracts";

import { projectPackage } from "./packages.js";
import { ProjectionError, projectSearch } from "./ted.js";

// The live sources research reads: OpenAlex and Crossref (M4); TED's search
// API, its daily notice packages and the model provider (M5). Over HTTPS, at
// fixed origins and paths only: a request names a provider, never a URL, so
// research cannot reach any other host; redirects are refused. Requests
// carry a generic user agent and nothing that identifies the platform's
// operator. TED's responses are projected before they leave the adapter
// (ted.ts, packages.ts), so nothing that names a person is ever recorded.
// The model provider's key is never read here: the environment's proxy
// injects it. The adapter never reaches the database: the worker's gateway
// records every call it makes (modules/experiments).

/** The only origins a source request can reach. */
export const SOURCE_ORIGINS: Readonly<Record<SourceProvider, string>> = {
  openalex: "https://api.openalex.org",
  crossref: "https://api.crossref.org",
  ted: "https://api.ted.europa.eu",
  "ted-packages": "https://ted.europa.eu",
  anthropic: "https://api.anthropic.com",
};

/** The only paths: the works collection, or one OpenAlex work; TED's search; one daily package; messages. */
const PATHS: Readonly<Record<SourceProvider, RegExp>> = {
  openalex: /^\/works(\/W[0-9]{1,12})?$/,
  crossref: /^\/works$/,
  ted: /^\/v3\/notices\/search$/,
  "ted-packages": /^\/packages\/daily\/[0-9]{9}$/,
  anthropic: /^\/v1\/messages$/,
};

/** The largest body a POST may send, in UTF-8 bytes; a provider without one takes GET requests only. */
const BODY_LIMITS: Readonly<Partial<Record<SourceProvider, number>>> = {
  ted: 8 * 1024,
  anthropic: 512 * 1024,
};

/**
 * The model provider's key, as the request carries it: a placeholder the
 * environment's proxy replaces. No key is ever read from anywhere.
 */
export const PROXY_INJECTED_KEY = "proxy-injected";

const ANTHROPIC_VERSION = "2023-06-01";

/** The providers whose requests carry query parameters: the others' requests carry none. */
const WITH_PARAMETERS: ReadonlySet<string> = new Set<SourceProvider>(["openalex", "crossref"]);

const PARAMETER_NAME = /^[a-z][a-z._-]{0,40}$/;

export type SourceUnavailableCode =
  | "source-refused"
  | "source-timeout"
  | "source-unreachable"
  | "source-too-large"
  | "source-malformed";

/**
 * A source request that could not be made or answered: its fixed code is
 * what the attempt records. Its message never contains the request.
 */
export class SourceUnavailable extends Error {
  readonly code: SourceUnavailableCode;
  constructor(code: SourceUnavailableCode) {
    super("The source did not answer.");
    this.name = "SourceUnavailable";
    this.code = code;
  }
}

export interface SourceOptions {
  /** How long a request may take, start to last byte. */
  readonly timeoutMilliseconds: number;
  /** The largest response body read. */
  readonly maxBytes: number;
  /** The user agent sent: generic, never an operator's name or address. */
  readonly userAgent: string;
  /** How long a daily package's download may take, start to last byte. */
  readonly packageTimeoutMilliseconds: number;
  /** The largest daily package read, compressed. */
  readonly maxPackageBytes: number;
  /** The most a daily package may unpack to. */
  readonly maxUnpackedBytes: number;
}

export const DEFAULT_SOURCE_OPTIONS: SourceOptions = {
  timeoutMilliseconds: 30_000,
  maxBytes: 8 * 1024 * 1024,
  userAgent: "EAE-research/1",
  packageTimeoutMilliseconds: 180_000,
  maxPackageBytes: 64 * 1024 * 1024,
  maxUnpackedBytes: 1024 * 1024 * 1024,
};

type Fetch = typeof globalThis.fetch;

/** The URL a source request reaches; throws for anything outside the fixed origins and paths. */
export function sourceUrl(request: SourceRequest): URL {
  if (!Object.hasOwn(SOURCE_ORIGINS, request.provider)) {
    throw new SourceUnavailable("source-refused");
  }
  const origin = (SOURCE_ORIGINS as Partial<Record<string, string>>)[request.provider];
  const path = (PATHS as Partial<Record<string, RegExp>>)[request.provider];
  if (origin === undefined || !(path?.test(request.path) ?? false)) {
    throw new SourceUnavailable("source-refused");
  }
  const limit = (BODY_LIMITS as Partial<Record<string, number>>)[request.provider];
  if (
    (!WITH_PARAMETERS.has(request.provider) && request.params.length > 0) ||
    (limit === undefined
      ? request.body !== undefined
      : typeof request.body !== "string" || Buffer.byteLength(request.body, "utf8") > limit)
  ) {
    throw new SourceUnavailable("source-refused");
  }
  const url = new URL(request.path, origin);
  for (const [name, value] of request.params) {
    if (!PARAMETER_NAME.test(name) || value.length > 2000) {
      throw new SourceUnavailable("source-refused");
    }
    url.searchParams.append(name, value);
  }
  return url;
}

async function readBytes(response: Response, maxBytes: number): Promise<Buffer> {
  if (response.body === null) {
    return Buffer.alloc(0);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      throw new SourceUnavailable("source-too-large");
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function readBounded(response: Response, maxBytes: number): Promise<string> {
  return (await readBytes(response, maxBytes)).toString("utf8");
}

/** A failure's body is not read: nothing of an error page is recorded. */
async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Nothing to release.
  }
}

/** A projection's text; anything it throws is the response's fault, recorded by a fixed code. */
function projected(project: () => string): string {
  try {
    return project();
  } catch (error) {
    throw new SourceUnavailable(error instanceof ProjectionError ? error.code : "source-malformed");
  }
}

function requestInit(request: SourceRequest, userAgent: string, signal: AbortSignal): RequestInit {
  const common = { redirect: "error", signal } as const;
  switch (request.provider) {
    case "openalex":
    case "crossref":
      return {
        method: "GET",
        ...common,
        headers: { accept: "application/json", "user-agent": userAgent },
      };
    case "ted":
      return {
        method: "POST",
        ...common,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "user-agent": userAgent,
        },
        body: request.body ?? "",
      };
    case "ted-packages":
      return { method: "GET", ...common, headers: { accept: "*/*", "user-agent": userAgent } };
    case "anthropic":
      return {
        method: "POST",
        ...common,
        headers: {
          accept: "application/json",
          "anthropic-version": ANTHROPIC_VERSION,
          "content-type": "application/json",
          "user-agent": userAgent,
          "x-api-key": PROXY_INJECTED_KEY,
        },
        body: request.body ?? "",
      };
  }
}

/** A live source fetch: one HTTPS request per call, no retries, no redirects. */
export function createSourceFetch(
  options: Partial<SourceOptions> = {},
  fetchImplementation: Fetch = globalThis.fetch,
): SourceFetch {
  const settings = { ...DEFAULT_SOURCE_OPTIONS, ...options };
  return async (request: SourceRequest): Promise<SourceResponse> => {
    const url = sourceUrl(request);
    const signal = AbortSignal.timeout(
      request.provider === "ted-packages"
        ? settings.packageTimeoutMilliseconds
        : settings.timeoutMilliseconds,
    );
    try {
      const response = await fetchImplementation(
        url,
        requestInit(request, settings.userAgent, signal),
      );
      switch (request.provider) {
        case "openalex":
        case "crossref":
        case "anthropic":
          return {
            status: response.status,
            body: await readBounded(response, settings.maxBytes),
          };
        case "ted": {
          if (!response.ok) {
            await discard(response);
            return { status: response.status, body: "" };
          }
          const raw = await readBytes(response, settings.maxBytes);
          return { status: response.status, body: projected(() => projectSearch(raw)) };
        }
        case "ted-packages": {
          if (!response.ok) {
            await discard(response);
            return { status: response.status, body: "" };
          }
          const raw = await readBytes(response, settings.maxPackageBytes);
          return {
            status: response.status,
            body: projected(() =>
              projectPackage(raw, { maxUnpackedBytes: settings.maxUnpackedBytes }),
            ),
          };
        }
      }
    } catch (error) {
      if (error instanceof SourceUnavailable) {
        throw error;
      }
      throw new SourceUnavailable(signal.aborted ? "source-timeout" : "source-unreachable");
    }
  };
}
