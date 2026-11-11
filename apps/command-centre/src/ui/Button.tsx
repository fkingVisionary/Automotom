import type { ReactNode, Ref } from "react";

export interface ButtonProps {
  readonly children: ReactNode;
  /** What pressing the button does. Not called while the button is unavailable. */
  readonly onPress?: () => void;
  /**
   * The button cannot be used right now (its action is under way, or must
   * wait). It says so to assistive technology and ignores being pressed, but
   * it stays focusable: a `disabled` button drops the keyboard focus, and
   * whoever pressed it with the keyboard would be left nowhere on the page.
   */
  readonly unavailable?: boolean;
  readonly kind?: "primary" | "danger";
  /** `submit` submits the surrounding form, whose handler decides what happens. */
  readonly type?: "button" | "submit";
  readonly ref?: Ref<HTMLButtonElement>;
}

export function Button({
  children,
  onPress,
  unavailable = false,
  kind,
  type = "button",
  ref,
}: ButtonProps) {
  return (
    <button
      type={type}
      className={kind === undefined ? "button" : `button button--${kind}`}
      aria-disabled={unavailable ? "true" : undefined}
      ref={ref}
      onClick={(event) => {
        if (unavailable) {
          // Also stops a submit button from submitting its form.
          event.preventDefault();
          return;
        }
        onPress?.();
      }}
    >
      {children}
    </button>
  );
}
