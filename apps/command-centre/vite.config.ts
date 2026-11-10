import { defineConfig } from "vite";

import {
  commandCentreConfig,
  DEFAULT_API_PROXY_TARGET,
  readApiProxyTargetSetting,
  REPOSITORY_ENV_FILE,
  resolveApiProxyTarget,
} from "./config/serving.js";

// Entry point of the build and of the development and preview servers. The
// configuration itself is in config/serving.ts, which the tests share.
export default defineConfig(({ command }) => {
  // Only the servers have a setting (the proxy target). A build reads nothing
  // from the environment, so the bundle is the same wherever it is built.
  const apiTarget =
    command === "serve"
      ? resolveApiProxyTarget(readApiProxyTargetSetting(process.env, REPOSITORY_ENV_FILE))
      : DEFAULT_API_PROXY_TARGET;
  return commandCentreConfig({ apiTarget });
});
