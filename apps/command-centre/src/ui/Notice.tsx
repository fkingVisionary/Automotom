import type { ReactNode } from "react";

import type { ApiFailure } from "../api/client.js";
import { explainFailure } from "../api/failures.js";

export type NoticeKind = "info" | "success" | "warning" | "error";

export interface NoticeProps {
  readonly kind: NoticeKind;
  readonly title: string;
  readonly children?: ReactNode;
  /** So that another element can name this notice as its description. */
  readonly id?: string;
}

/**
 * A message about what just happened. Errors and warnings interrupt a screen
 * reader; the rest are announced when it is idle.
 */
export function Notice({ kind, title, children, id }: NoticeProps) {
  const urgent = kind === "error" || kind === "warning";
  return (
    <div className={`notice notice--${kind}`} role={urgent ? "alert" : "status"} id={id}>
      <p className="notice__title">{title}</p>
      {children === undefined ? null : <div className="notice__body">{children}</div>}
    </div>
  );
}

/** The reference to quote when reporting a failure the API answered. */
export function Reference({ requestId }: { readonly requestId: string | undefined }) {
  if (requestId === undefined) {
    return null;
  }
  return (
    <p className="reference">
      Reference: <code>{requestId}</code>
    </p>
  );
}

/** Why a request failed and what to do, in this app's own words. */
export function FailureExplanation({ failure }: { readonly failure: ApiFailure }) {
  const explanation = explainFailure(failure);
  return (
    <>
      <p>
        {explanation.summary} {explanation.advice}
      </p>
      <Reference requestId={explanation.requestId} />
    </>
  );
}
