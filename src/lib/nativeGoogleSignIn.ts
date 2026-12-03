import { SocialLogin } from "@capgo/capacitor-social-login";
import {
  extractGoogleAuthSafeErrorFields,
  logGoogleAuth,
} from "./googleAuthCaptureDiag";
import { isAndroid, isIOS, isNativeApp } from "./storage/utils/capacitorDetection";

let initializePromise: Promise<void> | null = null;

function getGoogleWebClientId(): string {
  const id = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID?.trim();
  if (!id) {
    throw new Error(
      "VITE_GOOGLE_WEB_CLIENT_ID is not set. Add it to .env.local for native Google Sign-In."
    );
  }
  return id;
}

function getGoogleIOSClientId(): string | undefined {
  const raw = import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID?.trim();
  if (!raw || raw.startsWith("PASTE_")) return undefined;
  return raw;
}

async function ensureGoogleSignInInitialized(): Promise<void> {
  if (!initializePromise) {
    const webClientId = getGoogleWebClientId();
    const iOSClientId = getGoogleIOSClientId();

    const google: {
      webClientId: string;
      mode: "online";
      iOSClientId?: string;
      iOSServerClientId?: string;
    } = {
      webClientId,
      mode: "online",
    };

    if (iOSClientId) {
      google.iOSClientId = iOSClientId;
      google.iOSServerClientId = webClientId;
    }

    if (isIOS()) {
      logGoogleAuth("init_started", { platform: "ios" });
    }
    const pending = SocialLogin.initialize({ google }).then(
      () => {
        if (isIOS()) {
          logGoogleAuth("init_completed", { platform: "ios", ok: true });
        }
      },
      (err: unknown) => {
        // iOS only: a failed init must not stick for the process lifetime.
        // Android keeps the rejected promise, matching the previous behavior.
        if (isIOS()) {
          initializePromise = null;
          logGoogleAuth("init_failed", {
            platform: "ios",
            ok: false,
            ...extractGoogleAuthSafeErrorFields(err, false),
          });
        }
        throw err;
      },
    );
    initializePromise = pending;
  }
  await initializePromise;
}

export function canUseNativeGoogleSignInAndroid(): boolean {
  return isNativeApp() && isAndroid();
}

export function canUseNativeGoogleSignInIOS(): boolean {
  return isNativeApp() && isIOS();
}

function collectCancelMarkers(error: unknown): string {
  const parts: string[] = [];
  if (error == null) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    parts.push(error.message, error.name);
  }
  if (typeof error === "object") {
    const o = error as Record<string, unknown>;
    for (const key of ["code", "message", "errorMessage", "error"]) {
      const v = o[key];
      if (typeof v === "string") parts.push(v);
      if (typeof v === "number") parts.push(String(v));
    }
  }
  return parts.join(" ");
}

const GOOGLE_CANCEL_MARKERS = [
  "cancelled",
  "canceled",
  "user cancelled",
  "user canceled",
  "12501",
  "sign_in_cancelled",
  "sign_in_canceled",
  "nocredentialexception",
];

export function isGoogleNativeSignInUserCancel(error: unknown): boolean {
  const haystack = collectCancelMarkers(error).toLowerCase();
  if (!haystack) return false;
  return GOOGLE_CANCEL_MARKERS.some((m) => haystack.includes(m));
}

async function readGoogleIdTokenFromLoginResult(): Promise<string> {
  let loginOk = false;
  try {
    const login = await SocialLogin.login({
      provider: "google",
      options: {},
    });
    loginOk = true;

    const result = login.result;
    const offline = !result || result.responseType === "offline";
    const idTokenOnline =
      result && result.responseType !== "offline"
        ? result.idToken?.trim() ?? ""
        : "";
    const hasIdToken = idTokenOnline.length > 0;

    logGoogleAuth("native_login_settled", {
      ok: true,
      offline_response: offline,
    });
    logGoogleAuth("token_present", { has_id_token: hasIdToken });

    if (!hasIdToken) {
      throw new Error("Google did not return an identity token.");
    }

    return idTokenOnline;
  } catch (err) {
    if (!loginOk) {
      logGoogleAuth("native_login_settled", { ok: false });
      logGoogleAuth("token_present", { has_id_token: false });
    }
    throw err;
  }
}

/**
 * Native Sign in with Google (Android only). Call only when
 * `canUseNativeGoogleSignInAndroid()` is true.
 */
export async function signInWithGoogleNativeAndroid(): Promise<string> {
  if (!canUseNativeGoogleSignInAndroid()) {
    throw new Error(
      "Native Google Sign-In is only available on the Android app."
    );
  }

  await ensureGoogleSignInInitialized();
  return readGoogleIdTokenFromLoginResult();
}

/**
 * Native Sign in with Google (iOS only). Call only when
 * `canUseNativeGoogleSignInIOS()` is true.
 */
export async function signInWithGoogleNativeIOS(): Promise<string> {
  if (!canUseNativeGoogleSignInIOS()) {
    throw new Error("Native Google Sign-In is only available on the iOS app.");
  }

  const iosClientId = getGoogleIOSClientId();
  if (!iosClientId) {
    throw new Error(
      "VITE_GOOGLE_IOS_CLIENT_ID is not set. Add it to .env.local for native Google Sign-In on iOS."
    );
  }

  await ensureGoogleSignInInitialized();
  return readGoogleIdTokenFromLoginResult();
}
