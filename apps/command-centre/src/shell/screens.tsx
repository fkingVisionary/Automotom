import type { SessionState } from "../session/controller.js";
import { useServices } from "../services.js";
import { Button } from "../ui/Button.js";
import { FailureExplanation, Notice } from "../ui/Notice.js";
import { PageHeading } from "../ui/PageHeading.js";

import { Frame } from "./Frame.js";

// The screens shown instead of the shell while the session is not known to
// be live.

/** While the page asks the API whether there is a session. */
export function CheckingScreen() {
  return (
    <Frame>
      <PageHeading>Ecosystem command centre</PageHeading>
      <p role="status">Checking your session…</p>
    </Frame>
  );
}

/** The API could not say whether there is a session. Nothing is assumed, and nothing was ended. */
export function UndeterminedScreen({
  state,
}: {
  readonly state: Extract<SessionState, { status: "undetermined" }>;
}) {
  const { session } = useServices();
  return (
    <Frame>
      <PageHeading>The command centre cannot check your session</PageHeading>
      <Notice kind="error" title="The API did not say whether you are signed in.">
        <FailureExplanation failure={state.failure} />
      </Notice>
      <p>
        If you were signed in, you still are: nothing has been signed out. The command centre checks
        again by itself when it sees the API recover. You can also try again now.
      </p>
      <div className="actions">
        <Button
          kind="primary"
          onPress={() => {
            session.retry();
          }}
        >
          Try again
        </Button>
      </div>
    </Frame>
  );
}

/** Signing out was asked for, and the API did not confirm it. */
export function SignOutUnconfirmedScreen({
  state,
}: {
  readonly state: Extract<SessionState, { status: "sign-out-unconfirmed" }>;
}) {
  const { session } = useServices();
  return (
    <Frame>
      <PageHeading>Sign-out is not confirmed</PageHeading>
      {/*
        Taken away while it is tried again: a second failure then puts it back,
        and is announced, where a notice that never left would stay silent.
      */}
      {state.retrying ? (
        <p role="status">Signing out…</p>
      ) : (
        <Notice kind="error" title="The API did not confirm that you are signed out.">
          <FailureExplanation failure={state.failure} />
        </Notice>
      )}
      <p>
        Your session may still be active{state.everywhere ? ", here and on other devices" : ""}. Try
        again before you leave this device. A session that is not used ends by itself.
      </p>
      <div className="actions">
        <Button
          kind="primary"
          unavailable={state.retrying}
          onPress={() => {
            void session.retrySignOut();
          }}
        >
          {state.retrying ? "Signing out…" : "Try signing out again"}
        </Button>
      </div>
    </Frame>
  );
}

/**
 * Shown when the interface itself has failed. It uses nothing that could
 * fail in turn: no services, and no state.
 */
export function FatalScreen() {
  return (
    <div className="frame">
      <p className="frame__product">Ecosystem command centre</p>
      <main className="frame__card">
        <h1>The command centre has stopped working</h1>
        <div className="notice notice--error" role="alert">
          <p className="notice__title">Something went wrong in this page.</p>
          <div className="notice__body">
            <p>Reload the page to continue. If you were signed in, you still are.</p>
          </div>
        </div>
        <div className="actions">
          <button
            type="button"
            className="button button--primary"
            onClick={() => {
              window.location.reload();
            }}
          >
            Reload
          </button>
        </div>
      </main>
    </div>
  );
}
