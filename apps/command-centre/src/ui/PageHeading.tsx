import { useEffect, useRef } from "react";

/**
 * The heading of a screen or page. It takes the keyboard focus when it
 * appears: when one screen replaces another (signing in, the session
 * expiring, another page), people using a keyboard or a screen reader land on
 * the new content instead of where a button used to be.
 */
export function PageHeading({ children }: { readonly children: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <h1 tabIndex={-1} ref={heading}>
      {children}
    </h1>
  );
}
