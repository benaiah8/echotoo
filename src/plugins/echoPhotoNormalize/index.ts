import { registerPlugin } from "@capacitor/core";
import type { EchoPhotoNormalizePlugin } from "./definitions";

const EchoPhotoNormalize = registerPlugin<EchoPhotoNormalizePlugin>("EchoPhotoNormalize", {
  web: () => import("./web").then((module) => new module.EchoPhotoNormalizeWeb()),
});

export * from "./definitions";
export * from "./errors";
export { validateEchoPhotoNormalizeOptions } from "./validateOptions";
export { EchoPhotoNormalize };
