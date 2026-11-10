import type { SignedInState } from "../../session/controller.js";
import { useState } from "react";

import { useServices } from "../../services.js";
import { PageHeading } from "../../ui/PageHeading.js";
import { formatDateAndTime } from "../../ui/time.js";
import { AUTHENTICATION_METHOD_LABELS, ROLE_LABELS } from "../labels.js";

/** Who is signed in, the session, and ending it. */
export function AccountPage({ state }: { readonly state: SignedInState }) {
  const { session } = useServices();
  const [confirming, setConfirming] = useState(false);
  const busy = state.busy !== undefined;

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
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => {
                void session.signOut();
              }}
            >
              {state.busy === "signing-out" ? "Signing out…" : "Sign out"}
            </button>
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
              <button
                type="button"
                className="button button--danger"
                disabled={busy}
                onClick={() => {
                  void session.signOutEverywhere();
                }}
              >
                {state.busy === "signing-out-everywhere"
                  ? "Signing out everywhere…"
                  : "Yes, sign out everywhere"}
              </button>
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => {
                  setConfirming(false);
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="actions">
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => {
                  setConfirming(true);
                }}
              >
                Sign out everywhere…
              </button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
