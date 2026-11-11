import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

import {
  defaultClientConditions,
  type CommonServerOptions,
  type Connect,
  type Plugin,
  type ProxyOptions,
  type UserConfig,
} from "vite";

// How the command centre is built and served (Node.js side; nothing here is
// bundled for the browser). One definition is used by vite.config.ts and by
// the end-to-end tests, so what is tested is what runs.
//
// The browser reaches the API only through a same-origin proxy: the page and
// /api/* share one origin, so the API's session cookie (__Host-, Secure,
// HttpOnly, SameSite=Strict) and its CSRF rules apply unchanged, and no CORS
// is involved anywhere.

/** The app's directory. */
export const APP_ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The repository's .env file, which `pnpm dev` (the API) reads in development. */
export const REPOSITORY_ENV_FILE = fileURLToPath(new URL("../../../.env", import.meta.url));

/**
 * The one address the development server is opened at. It must be listed,
 * exactly, in the API's API_ALLOWED_ORIGINS: browsers send it as the Origin of
 * every state-changing request, and "localhost" is a different origin.
 */
export const DEV_HOST = "127.0.0.1";
export const DEV_PORT = 5173;
export const DEV_ORIGIN = `http://${DEV_HOST}:${String(DEV_PORT)}`;

/** Where the API listens by default (API_HOST and API_PORT in .env.example). */
export const DEFAULT_API_PROXY_TARGET = "http://127.0.0.1:3000";

/** The one setting of the development and preview servers: where /api/ is forwarded to. */
export const API_PROXY_TARGET_VARIABLE = "COMMAND_CENTRE_API_PROXY_TARGET";

/**
 * The setting's raw value: from the process environment, or else from the
 * .env file, of which nothing else is kept (it also holds the control plane's
 * settings, such as DATABASE_URL, which this app must never receive). The
 * file is parsed here rather than by Vite's loadEnv, which would also let the
 * file's NODE_ENV change how the bundle is built.
 */
export function readApiProxyTargetSetting(
  environment: Readonly<Record<string, string | undefined>>,
  envFile: string,
): string | undefined {
  const fromEnvironment = environment[API_PROXY_TARGET_VARIABLE];
  if (fromEnvironment !== undefined) {
    return fromEnvironment;
  }
  let contents: string;
  try {
    contents = readFileSync(envFile, "utf8");
  } catch {
    return undefined; // no .env file: the default applies
  }
  return parseEnv(contents)[API_PROXY_TARGET_VARIABLE];
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

const INVALID_TARGET = `${API_PROXY_TARGET_VARIABLE} must be the origin of an API on this machine, such as ${DEFAULT_API_PROXY_TARGET}: http, a loopback host, an optional port, and nothing else. (The value is not shown.)`;

/**
 * The origin requests to /api/ are forwarded to. Only plain http to this
 * machine is accepted: the proxy forwards credentials (the session cookie and
 * sign-in requests), so it must not be pointed anywhere else by a stray
 * setting. Errors never include the value.
 */
export function resolveApiProxyTarget(value: string | undefined): string {
  if (value === undefined || value.trim() === "") {
    return DEFAULT_API_PROXY_TARGET;
  }
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(INVALID_TARGET);
  }
  const plainOrigin =
    url.username === "" &&
    url.password === "" &&
    url.pathname === "/" &&
    url.search === "" &&
    url.hash === "";
  if (url.protocol !== "http:" || !LOOPBACK_HOSTS.has(url.hostname) || !plainOrigin) {
    throw new Error(INVALID_TARGET);
  }
  return url.origin;
}

/**
 * Whether a request header is one by which a client could claim to be someone
 * else: Forwarded, X-Real-IP and everything that starts with X-Forwarded-.
 * The API believes such headers only from proxies listed in
 * API_TRUSTED_PROXIES (none by default), and this proxy must never be listed.
 * As a second layer, it does not pass a client's own claims on.
 */
export function isClientAddressHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return lower === "forwarded" || lower === "x-real-ip" || lower.startsWith("x-forwarded-");
}

/**
 * Removes those headers from every request before anything else sees it. It
 * is done here, ahead of the proxy, and not in the proxy's own hook for
 * outgoing requests, which is skipped for requests that send `Expect`.
 */
function withoutClientAddressHeaders(): Plugin {
  const strip: Connect.NextHandleFunction = (request, _response, next) => {
    for (const name of Object.keys(request.headers)) {
      if (isClientAddressHeader(name)) {
        Reflect.deleteProperty(request.headers, name);
      }
    }
    next();
  };
  return {
    name: "ecosystem:no-client-address-headers",
    configureServer(server) {
      server.middlewares.use(strip);
    },
    configurePreviewServer(server) {
      server.middlewares.use(strip);
    },
  };
}

/** How long the proxy waits for the API before answering 502. */
export const PROXY_TIMEOUT_MS = 30_000;

/**
 * The proxy rule. Only paths under /api/ are forwarded, unchanged: no path,
 * cookie or Origin rewriting, and no added forwarding headers.
 */
export function apiProxy(target: string): Record<string, ProxyOptions> {
  return {
    "^/api/": {
      target,
      // Keep the browser's Host; the API never reads it, and nothing is rewritten.
      changeOrigin: false,
      // Do not add X-Forwarded-* either: the API would not believe them.
      xfwd: false,
      proxyTimeout: PROXY_TIMEOUT_MS,
    },
  };
}

const CONTENT_SECURITY_DIRECTIVES = [
  // Nothing is allowed unless listed, and everything listed is same-origin.
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  // Forms are handled by scripts; none is ever submitted by the browser.
  "form-action 'none'",
  // No HTML injection sinks (innerHTML and friends) without a policy, and no policies.
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
] as const;

/** The policy as a response header. The bundle has no inline script or style, so none is allowed. */
export const CONTENT_SECURITY_POLICY = [
  ...CONTENT_SECURITY_DIRECTIVES,
  "frame-ancestors 'none'",
].join("; ");

/**
 * The same policy for the <meta> tag built into index.html, so it travels
 * with the bundle whatever serves it. (Browsers ignore frame-ancestors in a
 * <meta> tag; the header and X-Frame-Options carry it.)
 */
export const CONTENT_SECURITY_POLICY_META = CONTENT_SECURITY_DIRECTIVES.join("; ");

/**
 * Response headers for the bundle's own files. Whatever serves the bundle in
 * production must send them too (see README.md, "Serving contract").
 *
 * Referrer-Policy is `same-origin`, not `no-referrer`: the API's CSRF check
 * needs the Origin header of same-origin requests, and the Fetch standard
 * lets `no-referrer` turn it into "null".
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
});

/** The development server cannot run under the policy (Vite's client injects styles), so it sends the rest. */
const DEVELOPMENT_HEADERS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    Object.entries(SECURITY_HEADERS).filter(([name]) => name !== "Content-Security-Policy"),
  ),
);

export interface Serving {
  /** Origin of the API that /api/ is forwarded to. */
  readonly apiTarget: string;
  /** Port to listen on. The default is DEV_PORT. */
  readonly port?: number;
}

function serverOptions(serving: Serving, headers: Readonly<Record<string, string>>) {
  return {
    host: DEV_HOST,
    port: serving.port ?? DEV_PORT,
    // A different port would be a different origin, which the API would refuse.
    strictPort: true,
    // Vite would otherwise answer preflights itself and add
    // Access-Control-Allow-Origin for loopback origins to proxied responses.
    cors: false,
    proxy: apiProxy(serving.apiTarget),
    headers: { ...headers },
  } satisfies CommonServerOptions;
}

/** Adds the Content-Security-Policy to the built index.html. */
function contentSecurityPolicyMeta(): Plugin {
  return {
    name: "ecosystem:content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: CONTENT_SECURITY_POLICY_META },
        injectTo: "head-prepend",
      },
    ],
  };
}

/** The complete Vite configuration of the command centre. */
export function commandCentreConfig(serving: Serving): UserConfig {
  return {
    root: APP_ROOT,
    // One page, with hash routing: unknown paths are 404, not the app.
    appType: "mpa",
    plugins: [contentSecurityPolicyMeta(), withoutClientAddressHeaders()],
    resolve: {
      // Workspace packages are consumed from their TypeScript source, never a
      // stale dist/ build (packages/README.md).
      conditions: ["@ecosystem/source", ...defaultClientConditions],
    },
    // The bundle is configuration-free: Vite reads no .env file for it, and no
    // variable in use has this prefix, so nothing from the environment is built in.
    envDir: false,
    envPrefix: "COMMAND_CENTRE_PUBLIC_",
    build: {
      outDir: "dist",
      emptyOutDir: true,
      // Source maps would publish the source next to the bundle.
      sourcemap: false,
      // No data: URLs, so the Content-Security-Policy needs no exceptions.
      assetsInlineLimit: 0,
    },
    server: serverOptions(serving, DEVELOPMENT_HEADERS),
    preview: serverOptions(serving, SECURITY_HEADERS),
  };
}
