import { ServicesProvider, useSessionState, type Services } from "./services.js";
import { CheckingScreen, SignOutUnconfirmedScreen, UndeterminedScreen } from "./shell/screens.js";
import { Shell } from "./shell/Shell.js";
import { SignInPage } from "./shell/SignInPage.js";

/** One screen per session state. The shell is rendered for a live session only. */
function Screen() {
  const state = useSessionState();
  switch (state.status) {
    case "checking":
      return <CheckingScreen />;
    case "undetermined":
      return <UndeterminedScreen state={state} />;
    case "signed-out":
      return <SignInPage state={state} />;
    case "signed-in":
      return <Shell state={state} />;
    case "sign-out-unconfirmed":
      return <SignOutUnconfirmedScreen state={state} />;
  }
}

export function App({ services }: { readonly services: Services }) {
  return (
    <ServicesProvider services={services}>
      <Screen />
    </ServicesProvider>
  );
}
