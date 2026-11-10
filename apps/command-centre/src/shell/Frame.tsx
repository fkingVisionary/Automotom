import type { ReactNode } from "react";

import { SystemStatusSummary } from "../status/SystemStatus.js";

/** The layout of every screen outside the shell: one centred card, with the system status below. */
export function Frame({ children }: { readonly children: ReactNode }) {
  return (
    <div className="frame">
      <p className="frame__product">Ecosystem command centre</p>
      <main className="frame__card">{children}</main>
      <footer className="frame__status">
        <SystemStatusSummary />
      </footer>
    </div>
  );
}
