import { useEffect, useState } from "react";

import type { ApiFailure, ApiResult } from "../api/client.js";
import type { ResearchApi } from "../api/endpoints.js";
import { useServices } from "../services.js";

export type Loaded<TData> =
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly data: TData }
  | { readonly status: "failed"; readonly failure: ApiFailure };

/** How a view reads its data. It must be the same function on every render (defined at module level, or memoised). */
export type ResearchLoad<TData> = (
  api: ResearchApi,
  signal: AbortSignal,
) => Promise<ApiResult<TData>>;

/**
 * Reads a view's research data when the view appears, and again when the
 * supervisor asks ("Try again"); never on a timer, and never because of
 * activity. The request uses the session, so the session controller is told
 * before it is sent, and told when the API refuses it as UNAUTHENTICATED,
 * which is the only answer that ends the session. A view that goes away
 * abandons its request, and its answer is dropped.
 */
export function useResearch<TData>(load: ResearchLoad<TData>): {
  readonly state: Loaded<TData>;
  readonly retry: () => void;
} {
  const { session, research } = useServices();
  const [attempt, setAttempt] = useState(0);
  const [answered, setAnswered] = useState<
    { readonly attempt: number; readonly state: Loaded<TData> } | undefined
  >(undefined);

  useEffect(() => {
    const use = session.useSession();
    if (use === undefined) {
      return undefined;
    }
    const request = new AbortController();
    void load(research, request.signal).then((result) => {
      if (request.signal.aborted || result.kind === "aborted") {
        return;
      }
      if (result.kind === "ok") {
        setAnswered({ attempt, state: { status: "loaded", data: result.data } });
      } else if (result.kind === "refused" && result.code === "UNAUTHENTICATED") {
        use.refused();
      } else {
        setAnswered({ attempt, state: { status: "failed", failure: result } });
      }
    });
    return () => {
      request.abort();
    };
  }, [load, attempt, session, research]);

  return {
    state: answered?.attempt === attempt ? answered.state : { status: "loading" },
    retry: () => {
      setAttempt((previous) => previous + 1);
    },
  };
}
