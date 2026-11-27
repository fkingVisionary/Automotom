import { useRef, type ReactNode, type RefObject } from "react";

import { Button } from "../ui/Button.js";
import { FailureExplanation, Notice } from "../ui/Notice.js";
import { PageHeading } from "../ui/PageHeading.js";

import { useRegistry, type Loaded, type RegistryLoad } from "./useRegistry.js";

/** The registry's records come from the database: no figure on these pages is mock data. */
export function RegistryNote() {
  return (
    <p className="research__note" role="note">
      Environment A: research agents and their strategies, as recorded in the registry. Research
      carries no authority and no claim on capital.
    </p>
  );
}

/** What to say when the API has no such record (404), instead of the general explanation. */
export interface NotFound {
  readonly title: string;
  readonly href: string;
  readonly link: string;
}

export interface RegistryLayoutProps<TData> {
  readonly title: string;
  /** Stable across renders (`useCallback`) unless what the page reads changes. */
  readonly load: RegistryLoad<TData>;
  readonly notFound?: NotFound;
  readonly children: (data: TData) => ReactNode;
}

/** A registry page: its heading, then its data, or why it could not be loaded. */
export function RegistryLayout<TData>({
  title,
  load,
  notFound,
  children,
}: RegistryLayoutProps<TData>) {
  const { state, retry } = useRegistry(load);
  // "Try again" goes away with its notice: the focus goes back to the heading first.
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <PageHeading ref={heading}>{title}</PageHeading>
      <RegistryNote />
      <Data state={state} notFound={notFound} heading={heading} retry={retry}>
        {children}
      </Data>
    </>
  );
}

/** One part of a page that loads by itself (a summary, a table page). */
export function Data<TData>({
  state,
  retry,
  notFound,
  heading,
  children,
}: {
  readonly state: Loaded<TData>;
  readonly retry: () => void;
  readonly notFound?: NotFound | undefined;
  readonly heading?: RefObject<HTMLHeadingElement | null>;
  readonly children: (data: TData) => ReactNode;
}) {
  switch (state.status) {
    case "loading":
      return (
        <p className="research__loading" role="status">
          Loading from the registry…
        </p>
      );
    case "failed":
      return state.failure.kind === "refused" &&
        state.failure.code === "NOT_FOUND" &&
        notFound !== undefined ? (
        <Notice kind="error" title={notFound.title}>
          <p>
            <a href={notFound.href}>{notFound.link}</a>
          </p>
        </Notice>
      ) : (
        <Notice kind="error" title="The registry could not be read.">
          <FailureExplanation failure={state.failure} />
          <Button
            onPress={() => {
              heading?.current?.focus();
              retry();
            }}
          >
            Try again
          </Button>
        </Notice>
      );
    case "loaded":
      return <>{children(state.data)}</>;
  }
}
