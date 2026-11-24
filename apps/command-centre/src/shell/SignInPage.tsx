import { useState, type SubmitEvent } from "react";

import type { SessionState, SignedOutReason, SignInProblem } from "../session/controller.js";
import { useServices } from "../services.js";
import { Button } from "../ui/Button.js";
import { FailureExplanation, Notice, Reference } from "../ui/Notice.js";
import { PageHeading } from "../ui/PageHeading.js";
import { formatTime } from "../ui/time.js";

import { Frame } from "./Frame.js";

type SignedOutState = Extract<SessionState, { status: "signed-out" }>;

/** The id of the notice that says why the sign-in page is shown. */
const REASON_ID = "sign-in-reason";

/** Why the sign-in page is shown, when there is something to say. */
function ReasonNotice({ reason }: { readonly reason: SignedOutReason }) {
  switch (reason) {
    case "not-signed-in":
      return null;
    case "signed-out":
      return <Notice id={REASON_ID} kind="success" title="You have signed out." />;
    case "signed-out-everywhere":
      return (
        <Notice id={REASON_ID} kind="success" title="You have signed out everywhere.">
          <p>Every session of your account has ended, on every device.</p>
        </Notice>
      );
    case "signed-out-elsewhere":
      return <Notice id={REASON_ID} kind="info" title="You signed out in another tab." />;
    case "locked":
      return (
        <Notice id={REASON_ID} kind="warning" title="This page has locked.">
          <p>
            Since this page last checked your session, it sent requests that may have kept it going,
            so the session may still be active on the server for a while. Sign in again to continue.
            To end the session, sign in and then sign out.
          </p>
        </Notice>
      );
    case "expired":
      return (
        <Notice id={REASON_ID} kind="info" title="Your session has expired.">
          <p>
            Sessions end when they have not been used for a while, and after a fixed time in any
            case. Sign in again to continue.
          </p>
        </Notice>
      );
    case "ended":
      return (
        <Notice id={REASON_ID} kind="info" title="Your session has ended.">
          <p>Sign in again to continue.</p>
        </Notice>
      );
  }
}

function ProblemNotice({ problem }: { readonly problem: SignInProblem }) {
  switch (problem.kind) {
    case "invalid-input":
      return (
        <Notice kind="error" title="Enter your email address and password.">
          <p>One of them is missing or too long.</p>
        </Notice>
      );
    case "invalid-credentials":
      return (
        <Notice kind="error" title="The email address or password is incorrect.">
          <p>Check both and try again.</p>
        </Notice>
      );
    case "throttled":
      return (
        <Notice kind="error" title="Too many sign-in attempts.">
          <p>
            {problem.retryAt === undefined
              ? "Wait a while before trying again."
              : `You can try again at ${formatTime(problem.retryAt)}.`}{" "}
            Attempts made before then are counted too.
          </p>
        </Notice>
      );
    case "insecure-context":
      return (
        <Notice kind="error" title="This page is not on a secure connection.">
          <p>
            Signing in needs HTTPS (or this machine's own address), because the browser would not
            keep the session cookie otherwise. Nothing was sent.
          </p>
        </Notice>
      );
    case "cookie-not-kept":
      return (
        <Notice kind="error" title="Your browser did not keep the session.">
          <p>
            The sign-in was accepted, but the browser did not send the session cookie back. Allow
            cookies for this site and try again.
          </p>
        </Notice>
      );
    case "session-replaced":
      return (
        <Notice kind="error" title="Another sign-in from this browser took this one's place.">
          <p>
            Someone signed in from another tab of this browser at the same moment, so this sign-in
            is not the browser's session. Sign in again here, or continue in the other tab.
          </p>
        </Notice>
      );
    case "origin-refused":
      return (
        <Notice kind="error" title="The API does not accept sign-ins from this address.">
          <p>
            The command centre must be opened at an address the API is configured to allow. Nothing
            is wrong with your email address or password.
          </p>
          <Reference requestId={problem.requestId} />
        </Notice>
      );
    case "failed":
      return (
        <Notice kind="error" title="Signing in did not work.">
          <FailureExplanation failure={problem.failure} />
        </Notice>
      );
  }
}

/** The sign-in form. The password lives only in this form's state, and only until it is sent. */
export function SignInPage({ state }: { readonly state: SignedOutState }) {
  const { session } = useServices();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // The controller withdraws the problem when the wait is over.
  const waiting = state.problem?.kind === "throttled" && state.problem.retryAt !== undefined;
  const unavailable = state.signingIn || waiting;

  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    // The form is never submitted by the browser: that would put the
    // credentials in a page navigation.
    event.preventDefault();
    if (unavailable) {
      return; // also when Enter is pressed in a field
    }
    const credentials = { email, password };
    setPassword("");
    void session.signIn(credentials);
  };

  return (
    <Frame>
      <PageHeading {...(state.reason === "not-signed-in" ? {} : { describedBy: REASON_ID })}>
        Sign in
      </PageHeading>
      <ReasonNotice reason={state.reason} />
      {state.problem === undefined ? null : <ProblemNotice problem={state.problem} />}
      <form className="form" method="post" onSubmit={submit}>
        <label htmlFor="sign-in-email">Email address</label>
        <input
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={254}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        <label htmlFor="sign-in-password">Password</label>
        <input
          id="sign-in-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={1024}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
        <Button type="submit" kind="primary" unavailable={unavailable}>
          {state.signingIn ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </Frame>
  );
}
