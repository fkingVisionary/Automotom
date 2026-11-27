import type { RouteMetrics, SystemMetrics } from "@ecosystem/contracts";
import type { Database } from "@ecosystem/database";
import type { FastifyInstance, RawServerDefault } from "fastify";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Logger } from "@ecosystem/logging";

// Request metrics of this API process (P0-008, minimal): counts by route
// pattern and status class, with mean and maximum response times. In memory,
// since the process started; no external monitoring service is needed to see
// load, errors and latency while research operations run.

type ApiInstance = FastifyInstance<RawServerDefault, IncomingMessage, ServerResponse, Logger>;

interface RouteCounter {
  readonly method: string;
  readonly route: string;
  requests: number;
  totalMs: number;
  maxMs: number;
  readonly statusClasses: { "2xx": number; "3xx": number; "4xx": number; "5xx": number };
}

export interface RequestMetrics {
  /** Counts every response, from an onResponse hook that never fails. */
  install(app: ApiInstance): void;
  snapshot(database: Database): SystemMetrics;
}

function statusClass(status: number): keyof RouteCounter["statusClasses"] {
  if (status >= 500) {
    return "5xx";
  }
  if (status >= 400) {
    return "4xx";
  }
  if (status >= 300) {
    return "3xx";
  }
  return "2xx";
}

export function createRequestMetrics(now: () => Date = () => new Date()): RequestMetrics {
  const startedAt = now();
  const routes = new Map<string, RouteCounter>();
  let total = 0;
  let unmatched = 0;

  return {
    install(app) {
      app.addHook("onResponse", (request, reply, done) => {
        try {
          total++;
          // The route's pattern, never the concrete URL: no ids or query strings.
          const route = request.routeOptions.url;
          if (route === undefined) {
            unmatched++;
          } else {
            const key = `${request.method} ${route}`;
            let counter = routes.get(key);
            if (counter === undefined) {
              counter = {
                method: request.method,
                route,
                requests: 0,
                totalMs: 0,
                maxMs: 0,
                statusClasses: { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 },
              };
              routes.set(key, counter);
            }
            const elapsed = reply.elapsedTime;
            counter.requests++;
            counter.totalMs += elapsed;
            counter.maxMs = Math.max(counter.maxMs, elapsed);
            counter.statusClasses[statusClass(reply.statusCode)]++;
          }
        } catch {
          // Metrics never affect a request.
        }
        done();
      });
    },

    snapshot(database) {
      const pool = database.$client;
      const memory = process.memoryUsage();
      const byRoute: RouteMetrics[] = [...routes.values()]
        .map((counter) => ({
          method: counter.method,
          route: counter.route,
          requests: counter.requests,
          statusClasses: { ...counter.statusClasses },
          meanMs: counter.requests === 0 ? 0 : counter.totalMs / counter.requests,
          maxMs: counter.maxMs,
        }))
        .sort((a, b) => a.route.localeCompare(b.route) || a.method.localeCompare(b.method));
      return {
        startedAt: startedAt.toISOString(),
        uptimeSeconds: Math.max(0, (now().getTime() - startedAt.getTime()) / 1000),
        memory: { rssBytes: memory.rss, heapUsedBytes: memory.heapUsed },
        database: {
          totalConnections: pool.totalCount,
          idleConnections: pool.idleCount,
          waitingRequests: pool.waitingCount,
        },
        requests: { total, unmatched, routes: byRoute },
      };
    },
  };
}
