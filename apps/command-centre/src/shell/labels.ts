import type { AuthenticationMethod, UserRole } from "@ecosystem/contracts";

// Names for the contract's values. A new role or method does not compile
// until it has a name here.

export const ROLE_LABELS: Readonly<Record<UserRole, string>> = {
  supervisor: "Supervisor",
};

export const AUTHENTICATION_METHOD_LABELS: Readonly<Record<AuthenticationMethod, string>> = {
  password: "Password",
};
