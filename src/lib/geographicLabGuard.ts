/**
 * Fail closed when the geographic write lab is opted in.
 * A loopback URL is necessary, and the disposable database must return
 * the marker this process was given. Production is never probed.
 */
import { geographicPersistenceLabEnabledFor } from "./featureFlags";

const PRODUCTION_PROJECT_REF = "otfbgcvxevwtybfltvuf";

export function geographicLabOptIn(env?: {
  dev: boolean;
  mode: string;
  localOptIn: string | undefined;
}): boolean {
  return geographicPersistenceLabEnabledFor({
    dev: env?.dev ?? import.meta.env.DEV === true,
    mode: env?.mode ?? import.meta.env.MODE,
    localOptIn: env?.localOptIn ?? import.meta.env.VITE_GEOGRAPHIC_PERSISTENCE_LOCAL,
  });
}

/** True only for an http loopback URL that is not the production project. */
export function geographicEndpointIsDisposableLocal(url: string | null | undefined): boolean {
  if (!url) return false;
  if (url.toLowerCase().includes(PRODUCTION_PROJECT_REF)) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:") return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  return host === "127.0.0.1" || host === "localhost";
}

let confirmedMarker: string | null = null;

export function resetGeographicLabGuardForTests(): void {
  confirmedMarker = null;
}

export async function assertDisposableLabReady(env?: {
  enabled?: boolean;
  url?: string;
  marker?: string;
  anonKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const enabled = env?.enabled ?? geographicLabOptIn();
  if (!enabled) return;
  const url = env?.url ?? import.meta.env.VITE_SUPABASE_URL;
  const marker = env?.marker ?? import.meta.env.VITE_GEOGRAPHIC_LAB_MARKER;
  if (!geographicEndpointIsDisposableLocal(url) || !url) {
    throw new Error("Geographic lab refused a Supabase URL that is not the disposable local stack.");
  }
  if (!marker || marker.length < 16) {
    throw new Error("Geographic lab marker is missing.");
  }
  if (confirmedMarker === marker) return;
  const anon = env?.anonKey ?? import.meta.env.VITE_SUPABASE_ANON_KEY;
  const doFetch = env?.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch(`${url.replace(/\/$/, "")}/rest/v1/rpc/echotoo_lab_marker`, {
      method: "POST",
      headers: {
        apikey: anon ?? "",
        Authorization: `Bearer ${anon ?? ""}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: "{}",
    });
  } catch {
    throw new Error("Geographic lab marker was not confirmed.");
  }
  if (!response.ok) {
    throw new Error("Geographic lab marker was not confirmed.");
  }
  const body: unknown = await response.json();
  if (body !== marker) {
    throw new Error("Geographic lab marker did not match this process.");
  }
  confirmedMarker = marker;
}
