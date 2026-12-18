// src/lib/supabaseClient.ts
import { createClient } from "@supabase/supabase-js";
import { geographicEndpointIsDisposableLocal, geographicLabOptIn } from "./geographicLabGuard";
import {
  isDefinitiveInvalidRefreshFailure,
  latchInvalidRefresh,
} from "./authSessionRecovery";

const url = import.meta.env.VITE_SUPABASE_URL!;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY!;

if (geographicLabOptIn() && !geographicEndpointIsDisposableLocal(url)) {
  throw new Error("Geographic lab refused a Supabase URL that is not the disposable local stack.");
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

/** Sees the refresh rejection before GoTrue turns it into SIGNED_IN / SIGNED_OUT. */
const authAwareFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const url = requestUrl(input);
  if (!response.ok && response.status === 400 && url.includes("/token")) {
    const body = await response.clone().text().catch(() => "");
    if (isDefinitiveInvalidRefreshFailure({ url, status: response.status, body })) {
      latchInvalidRefresh();
    }
  }
  return response;
};

export const supabase = createClient(url, anon, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  global: {
    fetch: authAwareFetch,
  },
});
