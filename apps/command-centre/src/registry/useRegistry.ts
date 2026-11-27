import { useEffect, useState } from "react";

import type { ApiFailure, ApiResult } from "../api/client.js";
import type { RegistryApi } from "../api/endpoints.js";
import { useServices } from "../services.js";

export type Loaded<TData> =
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly data: TData }
  | { readonly status: "failed"; readonly failure: ApiFailure };

/** How a view reads its data. It must be stable across renders unless what it reads changes. */
export type RegistryLoad<TData> = (
  api: RegistryApi,
  signal: AbortSignal,
) => Promise<ApiResult<TData>>;

/**
 * Reads a registry view's data when the view appears, when what it reads
 * changes (a filter or a page), and when the supervisor asks ("Try again");
 * never on a timer. Like the research views: the session controller is told
 * before the request is sent, UNAUTHENTICATED ends the session, and an
 * abandoned request's answer is dropped.
 */
export function useRegistry<TData>(load: RegistryLoad<TData>): {
  readonly state: Loaded<TData>;
  readonly retry: () => void;
} {
  const { session, registry } = useServices();
  const [attempt, setAttempt] = useState(0);
  const [answered, setAnswered] = useState<
    | {
        readonly attempt: number;
        readonly load: RegistryLoad<TData>;
        readonly state: Loaded<TData>;
      }
    | undefined
  >(undefined);

  useEffect(() => {
    const use = session.useSession();
    if (use === undefined) {
      return undefined;
    }
    const request = new AbortController();
    void load(registry, request.signal).then((result) => {
      if (request.signal.aborted || result.kind === "aborted") {
        return;
      }
      if (result.kind === "ok") {
        setAnswered({ attempt, load, state: { status: "loaded", data: result.data } });
      } else if (result.kind === "refused" && result.code === "UNAUTHENTICATED") {
        use.refused();
      } else {
        setAnswered({ attempt, load, state: { status: "failed", failure: result } });
      }
    });
    return () => {
      request.abort();
    };
  }, [load, attempt, session, registry]);

  return {
    state:
      answered?.attempt === attempt && answered.load === load
        ? answered.state
        : { status: "loading" },
    retry: () => {
      setAttempt((previous) => previous + 1);
    },
  };
}
