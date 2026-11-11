import type { SignedInState } from "../../session/controller.js";
import { useEffect, useRef, useState } from "react";

import { useServices } from "../../services.js";
import { Button } from "../../ui/Button.js";
import { PageHeading } from "../../ui/PageHeading.js";
import { formatDateAndTime } from "../../ui/time.js";
import { AUTHENTICATION_METHOD_LABELS, ROLE_LABELS } from "../labels.js";

/** Who is signed in, the session, and ending it. */
export function AccountPage({ state }: { readonly state: SignedInState }) {
  const { session } = useServices();
  const [confirming, setConfirming] = useState(false);
  const busy = state.busy !== undefined;

  // Asking for confirmation replaces one button with two, and cancelling puts
  // it back. The keyboard focus follows, or it would be left on nothing: to
  // "Cancel" (the safe choice) when the question appears, and back to the
  // button that asked when it goes away.
  const ask = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) {
      (confirming ? cancel : ask).current?.focus();
    }
  }, [confirming]);
  const setAsking = (asking: boolean): void => {
    asked.current = true;
    setConfirming(asking);
  };

  return (
    <>
      <PageHeading>Account</PageHeading>
      <div className="dashboard">
        <section className="panel" aria-labelledby="identity-heading">
          <h2 id="identity-heading">Identity</h2>
          <dl className="facts">
            <div>
              <dt>Name</dt>
              <dd>{state.user.displayName}</dd>
            </div>
            <div>
              <dt>Email address</dt>
              <dd>{state.user.email}</dd>
            </div>
            <div>
              <dt>Role</dt>
              <dd>{ROLE_LABELS[state.user.role]}</dd>
            </div>
          </dl>
        </section>

        <section className="panel" aria-labelledby="account-session-heading">
          <h2 id="account-session-heading">This session</h2>
          <dl className="facts">
            <div>
              <dt>Signed in with</dt>
              <dd>
                {state.session.authenticationMethods
                  .map((method) => AUTHENTICATION_METHOD_LABELS[method])
                  .join(", ")}
              </dd>
            </div>
            <div>
              <dt>Ends if not used by</dt>
              <dd>{formatDateAndTime(state.session.idleExpiresAt)}</dd>
            </div>
            <div>
              <dt>Ends in any case at</dt>
              <dd>{formatDateAndTime(state.session.expiresAt)}</dd>
            </div>
          </dl>
          <div className="actions">
            <Button
              unavailable={busy}
              onPress={() => {
                void session.signOut();
              }}
            >
              {state.busy === "signing-out" ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        </section>

        <section className="panel" aria-labelledby="everywhere-heading">
          <h2 id="everywhere-heading">All sessions</h2>
          <p>
            Signing out everywhere ends every session of your account, on every device and browser,
            including this one.
          </p>
          {confirming ? (
            <div className="actions" role="group" aria-label="Confirm signing out everywhere">
              <Button
                kind="danger"
                unavailable={busy}
                onPress={() => {
                  void session.signOutEverywhere();
                }}
              >
                {state.busy === "signing-out-everywhere"
                  ? "Signing out everywhere…"
                  : "Yes, sign out everywhere"}
              </Button>
              <Button
                unavailable={busy}
                ref={cancel}
                onPress={() => {
                  setAsking(false);
                }}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <div className="actions">
              <Button
                unavailable={busy}
                ref={ask}
                onPress={() => {
                  setAsking(true);
                }}
              >
                Sign out everywhere…
              </Button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
