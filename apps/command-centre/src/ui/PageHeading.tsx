import { useEffect, useRef, type RefObject } from "react";

/**
 * The heading of a screen or page. It takes the keyboard focus when it
 * appears: when one screen replaces another (signing in, the session
 * expiring, another page), people using a keyboard or a screen reader land on
 * the new content instead of where a button used to be.
 */
export function PageHeading({
  children,
  describedBy,
  ref,
}: {
  readonly children: string;
  /**
   * For a page that must put the focus back on its heading later, when what
   * had the focus goes away while the heading stays (a "Try again" that goes
   * with its notice).
   */
  readonly ref?: RefObject<HTMLHeadingElement | null>;
  /**
   * The id of what explains why this screen is shown. A notice that is on the
   * page from the start is not announced by itself; as the description of the
   * heading that takes the focus, it is read out with it.
   */
  readonly describedBy?: string;
}) {
  const own = useRef<HTMLHeadingElement>(null);
  const heading = ref ?? own;
  useEffect(() => {
    heading.current?.focus();
    // A ref object does not change: this runs once, when the heading appears.
  }, [heading]);
  return (
    <h1 tabIndex={-1} ref={heading} aria-describedby={describedBy}>
      {children}
    </h1>
  );
}
