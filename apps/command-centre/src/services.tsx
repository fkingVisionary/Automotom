import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";

import type { RegistryApi, ResearchApi } from "./api/endpoints.js";
import type { SessionController, SessionState } from "./session/controller.js";
import type { HealthMonitor, SystemStatus } from "./status/monitor.js";

// What the interface is built on: the session controller and the health
// monitor, which live outside React (main.tsx creates them once) and are
// rendered through useSyncExternalStore, so a component shows exactly the
// state they hold; and the research data's endpoints, which only read.

export interface Services {
  readonly session: SessionController;
  readonly monitor: HealthMonitor;
  /** Environment A's research data. Every request goes through useResearch. */
  readonly research: ResearchApi;
  /** The agent and strategy registry and the audit trail. Every request goes through useRegistry. */
  readonly registry: RegistryApi;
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
