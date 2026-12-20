import { registerPlugin } from "@capacitor/core";
import type { EchoStabilityDiagnosticsPlugin } from "./definitions";

const EchoStabilityDiagnostics = registerPlugin<EchoStabilityDiagnosticsPlugin>(
  "EchoStabilityDiagnostics",
  {
    web: () =>
      import("./web").then((module) => new module.EchoStabilityDiagnosticsWeb()),
  },
);

export * from "./definitions";
export { EchoStabilityDiagnostics };
