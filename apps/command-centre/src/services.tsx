import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";

import type { SessionController, SessionState } from "./session/controller.js";
import type { HealthMonitor, SystemStatus } from "./status/monitor.js";

// What the interface is built on: the session controller and the health
// monitor. Both live outside React (main.tsx creates them once) and are
// rendered through useSyncExternalStore, so a component shows exactly the
// state they hold.

export interface Services {
  readonly session: SessionController;
  readonly monitor: HealthMonitor;
}

const ServicesContext = createContext<Services | undefined>(undefined);

export function ServicesProvider({
  services,
  children,
}: {
  readonly services: Services;
  readonly children: ReactNode;
}) {
  return <ServicesContext value={services}>{children}</ServicesContext>;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (services === undefined) {
    throw new Error("The component is rendered outside ServicesProvider.");
  }
  return services;
}

export function useSessionState(): SessionState {
  const { session } = useServices();
  return useSyncExternalStore(session.subscribe, session.getState);
}

export function useSystemStatus(): SystemStatus {
  const { monitor } = useServices();
  return useSyncExternalStore(monitor.subscribe, monitor.getState);
}
