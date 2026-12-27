import { registerPlugin } from "@capacitor/core";
import type { EchoLocationPlugin } from "./definitions";

const EchoLocation = registerPlugin<EchoLocationPlugin>("EchoLocation", {
  web: () => import("./web").then((module) => new module.EchoLocationWeb()),
});

export * from "./definitions";
export { EchoLocation };
