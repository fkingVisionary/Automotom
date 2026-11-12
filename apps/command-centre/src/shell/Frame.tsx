import type { ReactNode } from "react";

import { SystemStatusSummary } from "../status/SystemStatus.js";
import { Brand } from "../ui/Brand.js";

/**
 * The drawing beside the card: a core with bodies in orbit, as in the brand
 * mark. It is decoration, hidden from assistive technology, and holds no text.
 */
function Artwork() {
  return (
    <svg viewBox="0 0 360 300" fill="none" stroke="currentColor" focusable="false">
      <ellipse cx="180" cy="150" rx="158" ry="62" opacity="0.28" transform="rotate(-20 180 150)" />
      <ellipse cx="180" cy="150" rx="158" ry="62" opacity="0.28" transform="rotate(38 180 150)" />
      <circle cx="180" cy="150" r="104" opacity="0.16" strokeDasharray="2 7" />
      <circle cx="180" cy="150" r="30" opacity="0.5" />
      <circle cx="180" cy="150" r="11" fill="currentColor" stroke="none" />
      <g fill="currentColor" stroke="none">
        <circle cx="33" cy="203" r="6" />
        <circle cx="318" cy="72" r="4.5" opacity="0.8" />
        <circle cx="94" cy="64" r="5" opacity="0.9" />
        <circle cx="285" cy="232" r="7" />
        <circle cx="180" cy="46" r="3.5" opacity="0.65" />
        <circle cx="253" cy="224" r="3" opacity="0.5" />
        <circle cx="78" cy="181" r="3" opacity="0.5" />
      </g>
    </svg>
  );
}

/**
 * The layout of every screen outside the shell: an ink column with the brand
 * and, when it is given, a status below it, and one card beside the column.
 * It uses no services and keeps no state, so the screen that reports a failed
 * interface can use it.
 */
export function FrameLayout({
  children,
  status,
}: {
  readonly children: ReactNode;
  readonly status?: ReactNode;
}) {
  return (
    <div className="frame">
      <p className="frame__product">
        <Brand />
      </p>
      <div className="frame__art" aria-hidden="true">
        <Artwork />
      </div>
      <main className="frame__card">{children}</main>
      {status === undefined ? null : <footer className="frame__status">{status}</footer>}
    </div>
  );
}

/** The layout of a screen outside the shell, with the system status. */
export function Frame({ children }: { readonly children: ReactNode }) {
  return <FrameLayout status={<SystemStatusSummary />}>{children}</FrameLayout>;
}
