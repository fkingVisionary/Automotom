import { useEffect, useRef } from "react";

import { RegistryPage } from "../registry/RegistryPage.js";
import { ResearchPage } from "../research/ResearchPage.js";
import type { SignedInState } from "../session/controller.js";
import { useServices } from "../services.js";
import { SystemStatusSummary } from "../status/SystemStatus.js";
import { Brand } from "../ui/Brand.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icon.js";
import { FailureExplanation, Notice } from "../ui/Notice.js";
import { formatTime } from "../ui/time.js";

import { initials } from "./initials.js";
import { ROLE_LABELS } from "./labels.js";
import { iconForPlannedSection, PLANNED_SECTIONS, SECTIONS } from "./navigation.js";
import { AccountPage } from "./pages/AccountPage.js";
import { NotFoundPage } from "./pages/NotFoundPage.js";
import { OverviewPage } from "./pages/OverviewPage.js";
import { useRoute, type Route } from "./router.js";

function Page({ route, state }: { readonly route: Route; readonly state: SignedInState }) {
  switch (route) {
    case "overview":
      return <OverviewPage state={state} />;
    case "research":
      return <ResearchPage />;
    case "agents":
    case "strategies":
    case "experiments":
    case "mandates":
    case "activity":
      return <RegistryPage />;
    case "account":
      return <AccountPage state={state} />;
    case "not-found":
      return <NotFoundPage />;
  }
}

/** Says that the session is about to end, and offers to extend it when that is possible. */
function SessionNotices({ state }: { readonly state: SignedInState }) {
  const { session } = useServices();
  const endsAt = formatTime(state.session.lockAt);
  return (
    <>
      {state.expiring && state.session.limit === "idle" ? (
        <Notice kind="warning" title={`Your session ends at ${endsAt} unless you continue.`}>
          <p>Sessions end when they have not been used for a while.</p>
          <Button
            kind="primary"
            unavailable={state.busy !== undefined}
            onPress={() => {
              void session.staySignedIn();
            }}
          >
            {state.busy === "extending" ? "Extending…" : "Stay signed in"}
          </Button>
        </Notice>
      ) : null}
      {state.expiring && state.session.limit === "absolute" ? (
        <Notice kind="warning" title={`Your session ends at ${endsAt}.`}>
          <p>
            It has reached the longest time a session may last and cannot be extended. Sign in again
            to continue after that.
          </p>
        </Notice>
      ) : null}
      {state.extendFailure === undefined ? null : (
        <Notice kind="error" title="The session could not be extended.">
          <FailureExplanation failure={state.extendFailure} />
          <p>You are still signed in until {endsAt}.</p>
        </Notice>
      )}
    </>
  );
}

/** The signed-in interface: header, navigation and the current page. */
export function Shell({ state }: { readonly state: SignedInState }) {
  const { session } = useServices();
  const route = useRoute();
  const main = useRef<HTMLElement>(null);

  // "Stay signed in" disappears once the session has been extended: with its
  // warning, or because the warning is now about the limit that cannot be
  // extended. It had the keyboard focus, which goes to the content.
  const canExtend = state.expiring && state.session.limit === "idle";
  const couldExtend = useRef(canExtend);
  useEffect(() => {
    if (couldExtend.current && !canExtend) {
      main.current?.focus();
    }
    couldExtend.current = canExtend;
  }, [canExtend]);

  return (
    <div className="shell">
      <button
        type="button"
        className="skip-link"
        onClick={() => {
          main.current?.focus();
        }}
      >
        Skip to content
      </button>
      <header className="shell__header">
        <p className="shell__product">
          <Brand />
        </p>
        <SystemStatusSummary />
        <div className="identity">
          {/* Decoration: the name is beside it, in words. */}
          <span className="identity__avatar" aria-hidden="true">
            {initials(state.user.displayName)}
          </span>
          <p className="identity__who">
            <span className="identity__name">{state.user.displayName}</span>
            <span className="identity__role">{ROLE_LABELS[state.user.role]}</span>
          </p>
          <Button
            unavailable={state.busy !== undefined}
            onPress={() => {
              void session.signOut();
            }}
          >
            <Icon name="sign-out" />
            {state.busy === "signing-out" ? "Signing out…" : "Sign out"}
          </Button>
        </div>
      </header>
      <nav className="shell__nav" aria-label="Sections">
        <ul>
          {SECTIONS.map((section) => (
            <li key={section.route}>
              <a href={section.href} aria-current={route === section.route ? "page" : undefined}>
                <Icon name={section.route} />
                {section.label}
              </a>
            </li>
          ))}
        </ul>
        <p className="shell__nav-heading" id="planned-sections">
          Not available yet
        </p>
        <ul aria-labelledby="planned-sections">
          {PLANNED_SECTIONS.map((label) => (
            <li key={label}>
              <span className="shell__planned">
                <Icon name={iconForPlannedSection(label)} />
                {label}
              </span>
            </li>
          ))}
        </ul>
      </nav>
      <main className="shell__main" id="main" tabIndex={-1} ref={main}>
        <SessionNotices state={state} />
        <Page route={route} state={state} />
      </main>
    </div>
  );
}
