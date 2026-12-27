import { WebPlugin } from "@capacitor/core";
import type {
  EchoLocationPermission,
  EchoLocationPlugin,
  EchoLocationPosition,
  EchoLocationPositionOptions,
} from "./definitions";

/** Web builds keep the browser geolocation path. This stub is unused there. */
export class EchoLocationWeb extends WebPlugin implements EchoLocationPlugin {
  async checkPermission(): Promise<EchoLocationPermission> {
    return { status: "prompt", servicesEnabled: true };
  }

  async requestPermission(): Promise<EchoLocationPermission> {
    return { status: "prompt", servicesEnabled: true };
  }

  async getCurrentPosition(_options?: EchoLocationPositionOptions): Promise<EchoLocationPosition> {
    throw this.unimplemented("EchoLocation is native iOS only.");
  }

  async cancel(): Promise<void> {
    return;
  }
}
