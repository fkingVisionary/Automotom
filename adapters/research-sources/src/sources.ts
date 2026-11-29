import type {
  ResearchProvider,
  SourceFetch,
  SourceRequest,
  SourceResponse,
} from "@ecosystem/contracts";

// The live sources literature research reads (M4): OpenAlex and Crossref,
// over HTTPS, at fixed origins and paths only. A request names a provider,
// never a URL, so research cannot reach any other host; redirects are
// refused. Requests carry a generic user agent and nothing that identifies
// the platform's operator. The adapter never reaches the database: the
// worker's gateway records every call it makes (modules/experiments).

/** The only origins a source request can reach. */
export const SOURCE_ORIGINS: Readonly<Record<ResearchProvider, string>> = {
  openalex: "https://api.openalex.org",
  crossref: "https://api.crossref.org",
};

/** The only paths: the works collection, or one OpenAlex work. */
const PATHS: Readonly<Record<ResearchProvider, RegExp>> = {
  openalex: /^\/works(\/W[0-9]{1,12})?$/,
  crossref: /^\/works$/,
};

const PARAMETER_NAME = /^[a-z][a-z._-]{0,40}$/;

export type SourceUnavailableCode =
  "source-refused" | "source-timeout" | "source-unreachable" | "source-too-large";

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
}

export const DEFAULT_SOURCE_OPTIONS: SourceOptions = {
  timeoutMilliseconds: 30_000,
  maxBytes: 8 * 1024 * 1024,
  userAgent: "EAE-research/1",
};

type Fetch = typeof globalThis.fetch;

/** The URL a source request reaches; throws for anything outside the fixed origins and paths. */
export function sourceUrl(request: SourceRequest): URL {
  const origin = (SOURCE_ORIGINS as Partial<Record<string, string>>)[request.provider];
  const path = (PATHS as Partial<Record<string, RegExp>>)[request.provider];
  if (origin === undefined || !(path?.test(request.path) ?? false)) {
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

async function readBounded(response: Response, maxBytes: number): Promise<string> {
  if (response.body === null) {
    return "";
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
  return Buffer.concat(chunks).toString("utf8");
}

/** A live source fetch: one HTTPS GET per request, no retries, no redirects. */
export function createSourceFetch(
  options: Partial<SourceOptions> = {},
  fetchImplementation: Fetch = globalThis.fetch,
): SourceFetch {
  const settings = { ...DEFAULT_SOURCE_OPTIONS, ...options };
  return async (request: SourceRequest): Promise<SourceResponse> => {
    const url = sourceUrl(request);
    const signal = AbortSignal.timeout(settings.timeoutMilliseconds);
    try {
      const response = await fetchImplementation(url, {
        method: "GET",
        redirect: "error",
        signal,
        headers: { accept: "application/json", "user-agent": settings.userAgent },
      });
      return { status: response.status, body: await readBounded(response, settings.maxBytes) };
    } catch (error) {
      if (error instanceof SourceUnavailable) {
        throw error;
      }
      throw new SourceUnavailable(signal.aborted ? "source-timeout" : "source-unreachable");
    }
  };
}
