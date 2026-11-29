import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ApiFailure } from "../api/client.js";
import { FatalScreen } from "../shell/screens.js";
import type { Tone } from "../status/model.js";
import { NETWORK, refused, REQUEST_ID } from "../testing/fixtures.js";
import { paragraphs } from "../testing/render.js";

import { Brand } from "./Brand.js";
import { Button } from "./Button.js";
import { EmptyState } from "./EmptyState.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import { Icon, ICON_NAMES } from "./Icon.js";
import { FailureExplanation, Notice, Reference, type NoticeKind } from "./Notice.js";
import { PageHeading } from "./PageHeading.js";
import { StatusBadge } from "./StatusBadge.js";

// The small shared components, each by itself: what it says, how it is
// announced to a screen reader, and what the keyboard does with it.

/** Text that a response or an error may carry and the page must never show. */
const HOSTILE = "<img src=x onerror=alert(1)> postgres://admin:hunter2@db.internal/prod";

describe("Notice", () => {
  it.each<[NoticeKind, "alert" | "status"]>([
    ["error", "alert"],
    ["warning", "alert"],
    ["info", "status"],
    ["success", "status"],
  ])("announces one of kind %s with the role %s", (kind, role) => {
    render(
      <Notice kind={kind} title="What happened.">
        <p>What to do about it.</p>
      </Notice>,
    );

    expect(paragraphs(screen.getByRole(role))).toEqual(["What happened.", "What to do about it."]);
    expect(screen.queryByRole(role === "alert" ? "status" : "alert")).toBeNull();
  });
});

describe("Reference", () => {
  it("gives the request id to quote", () => {
    const { container } = render(<Reference requestId={REQUEST_ID} />);

    expect(container.textContent).toBe(`Reference: ${REQUEST_ID}`);
  });

  it("is left out when the API gave no request id", () => {
    const { container } = render(<Reference requestId={undefined} />);

    expect(container.childNodes).toHaveLength(0);
  });
});

describe("FailureExplanation", () => {
  it.each<[string, ApiFailure, string[]]>([
    [
      "a request that got no answer, without a reference",
      NETWORK,
      ["The command centre could not reach its server. Check your connection, then try again."],
    ],
    [
      "an error the API answered, with its request id and nothing else from the answer",
      {
        ...refused("INTERNAL_ERROR", 500, { details: { message: HOSTILE, stack: [HOSTILE] } }),
        ...{ message: HOSTILE },
      },
      [
        "The API ran into an unexpected error. If it keeps happening, report it with the reference below.",
        `Reference: ${REQUEST_ID}`,
      ],
    ],
    [
      "a refusal with a code this build does not know, without showing the code",
      refused(HOSTILE, 418, { details: HOSTILE }),
      [
        "The API refused the request. If it keeps happening, report it with the reference below.",
        `Reference: ${REQUEST_ID}`,
      ],
    ],
  ])("explains %s", (_name, failure, says) => {
    const { container } = render(<FailureExplanation failure={failure} />);

    expect(paragraphs(container)).toEqual(says);
    // And nothing beside those paragraphs.
    expect(container.textContent).toBe(says.join(""));
  });
});

describe("StatusBadge", () => {
  it.each<Tone>(["good", "warning", "bad", "unknown"])(
    "says the status in words, and marks the tone %s for the stylesheet only",
    (tone) => {
      const { container } = render(<StatusBadge tone={tone} label="Not ready" />);

      expect(container.textContent).toBe("Not ready");
      expect(screen.getByText("Not ready").className).toBe(`badge badge--${tone}`);
    },
  );
});

describe("EmptyState", () => {
  it("says what is missing, and why", () => {
    const { container } = render(
      <EmptyState title="No agents yet">This release cannot create or run agents.</EmptyState>,
    );

    expect(paragraphs(container)).toEqual([
      "No agents yet",
      "This release cannot create or run agents.",
    ]);
  });

  it("says it in words alone, whichever drawing is beside them", () => {
    const { container } = render(
      <EmptyState title="Nothing recorded yet" icon="activity">
        Activity appears here once the audit log exists.
      </EmptyState>,
    );

    expect(container.textContent).toBe(
      "Nothing recorded yetActivity appears here once the audit log exists.",
    );
    expect(container.querySelectorAll("svg[aria-hidden='true']")).toHaveLength(1);
  });
});

/** What a drawing must be to be decoration only: unseen by assistive technology, out of the keyboard's way, wordless. */
function expectDecoration(drawing: Element | null): void {
  expect(drawing?.tagName.toLowerCase()).toBe("svg");
  expect(drawing?.getAttribute("aria-hidden")).toBe("true");
  expect(drawing?.getAttribute("focusable")).toBe("false");
  expect(drawing?.textContent).toBe("");
  expect(drawing?.querySelector("title, desc, text, a, [tabindex], [style]")).toBeNull();
  // And it is a drawing: an empty one would pass everything above.
  expect(drawing?.querySelectorAll("path, circle, rect, ellipse").length).toBeGreaterThan(0);
}

describe("Icon", () => {
  it("has the drawings that the interface uses", () => {
    expect([...ICON_NAMES].sort()).toEqual([
      "account",
      "activity",
      "agents",
      "approvals",
      "empty",
      "experiments",
      "incident",
      "mandates",
      "overview",
      "policies",
      "refresh",
      "research",
      "sign-out",
      "strategies",
    ]);
  });

  it.each(ICON_NAMES)("draws '%s' as decoration", (name) => {
    const { container } = render(<Icon name={name} />);

    expect(container.childNodes).toHaveLength(1);
    expectDecoration(container.firstElementChild);
  });
});

describe("Brand", () => {
  it("names the product in words, beside a mark that says nothing", () => {
    const { container } = render(
      <p>
        <Brand />
      </p>,
    );

    expect(paragraphs(container)).toEqual(["Ecosystem command centre"]);
    expectDecoration(container.querySelector("svg"));
    expect(container.querySelectorAll("svg")).toHaveLength(1);
  });
});

describe("PageHeading", () => {
  it("is the page's main heading, and takes the keyboard focus when it appears", () => {
    render(<PageHeading>Account</PageHeading>);

    const heading = screen.getByRole("heading", { level: 1, name: "Account" });
    expect(document.activeElement).toBe(heading);
  });

  it("does not take the focus back when it is rendered again", async () => {
    const page = (title: string) => (
      <>
        <PageHeading>{title}</PageHeading>
        <input aria-label="Email address" />
      </>
    );
    const { rerender } = render(page("Sign in"));
    const field = screen.getByLabelText("Email address");
    await userEvent.setup().click(field);

    rerender(page("Sign in again"));

    expect(screen.getByRole("heading").textContent).toBe("Sign in again");
    expect(document.activeElement).toBe(field);
  });
});

describe("Button", () => {
  it("does what it is for once each time it is pressed: by pointer, Enter or Space", async () => {
    const onPress = vi.fn();
    const user = userEvent.setup();
    render(<Button onPress={onPress}>Check again</Button>);
    const button = screen.getByRole("button", { name: "Check again" });

    await user.click(button);
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onPress).toHaveBeenCalledTimes(3);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });

  it("ignores being pressed while it is unavailable, says so to assistive technology, and still takes the focus", async () => {
    const onPress = vi.fn();
    const user = userEvent.setup();
    render(
      <Button onPress={onPress} unavailable>
        Checking…
      </Button>,
    );
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Checking…" });

    await user.tab();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    await user.click(button);

    expect(onPress).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    // A `disabled` button would have dropped the focus that Tab gave it.
    expect(button.disabled).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it.each<[string, boolean, number]>([
    ["submits its form", false, 1],
    ["does not submit its form while it is unavailable", true, 0],
  ])("as a submit button, %s", async (_name, unavailable, submissions) => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" unavailable={unavailable}>
          Sign in
        </Button>
      </form>,
    );

    await userEvent.setup().click(screen.getByRole("button", { name: "Sign in" }));

    expect(onSubmit).toHaveBeenCalledTimes(submissions);
  });
});

describe("ErrorBoundary", () => {
  function Content({ fails }: { readonly fails: boolean }) {
    if (fails) {
      throw new Error(HOSTILE);
    }
    return <p>The interface</p>;
  }

  const boundary = (fails: boolean) => (
    <ErrorBoundary fallback={<p>The fallback</p>}>
      <p>Beside the failure</p>
      <Content fails={fails} />
    </ErrorBoundary>
  );

  it("shows what it contains while that renders", () => {
    const { container } = render(boundary(false));

    expect(paragraphs(container)).toEqual(["Beside the failure", "The interface"]);
  });

  it("replaces everything it contains with the fallback when a part fails to render, and shows nothing of the error", () => {
    // As main.tsx does: React would otherwise report the error to the console,
    // which the test setup treats as a failure, as it would any other output.
    const { container, rerender } = render(boundary(false), { onCaughtError: () => undefined });

    rerender(boundary(true));

    expect(paragraphs(container)).toEqual(["The fallback"]);
    expect(container.textContent).toBe("The fallback");
  });
});

describe("FatalScreen", () => {
  it("says that the page has failed, without needing any service, and reloads the page on request", async () => {
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
    render(<FatalScreen />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "The command centre has stopped working",
    );
    expect(paragraphs(screen.getByRole("alert"))).toEqual([
      "Something went wrong in this page.",
      "Reload the page to continue. If you were signed in, you still are.",
    ]);
    expect(reload).not.toHaveBeenCalled();

    await userEvent.setup().click(screen.getByRole("button", { name: "Reload" }));

    expect(reload).toHaveBeenCalledTimes(1);
  });
});
