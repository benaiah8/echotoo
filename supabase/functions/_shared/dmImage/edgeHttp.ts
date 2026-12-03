import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse } from "../push/edgeAuth.ts";

export { corsHeaders, jsonResponse };

export type EdgeEnv = {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
};

export function readEdgeEnv(): EdgeEnv | null {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")?.trim() ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return null;
  return { supabaseUrl, anonKey, serviceRoleKey };
}

export function userClient(env: EdgeEnv, token: string): SupabaseClient {
  return createClient(env.supabaseUrl, env.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

export function serviceClient(env: EdgeEnv): SupabaseClient {
  return createClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export async function requireUser(req: Request): Promise<
  | {
      ok: true;
      env: EdgeEnv;
      token: string;
      userId: string;
      asUser: SupabaseClient;
      admin: SupabaseClient;
    }
  | { ok: false; response: Response }
> {
  if (req.method === "OPTIONS") {
    return { ok: false, response: new Response("ok", { headers: corsHeaders }) };
  }
  if (req.method !== "POST") {
    return { ok: false, response: jsonResponse({ error: "Method not allowed" }, 405) };
  }

  const env = readEdgeEnv();
  if (!env) {
    return { ok: false, response: jsonResponse({ error: "Server misconfigured" }, 500) };
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return {
      ok: false,
      response: jsonResponse({ error: "Missing or invalid Authorization header" }, 401),
    };
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return { ok: false, response: jsonResponse({ error: "Missing bearer token" }, 401) };
  }

  const probe = createClient(env.supabaseUrl, env.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const {
    data: { user },
    error,
  } = await probe.auth.getUser(token);
  if (error || !user?.id) {
    return { ok: false, response: jsonResponse({ error: "Unauthorized" }, 401) };
  }

  return {
    ok: true,
    env,
    token,
    userId: user.id,
    asUser: userClient(env, token),
    admin: serviceClient(env),
  };
}

export function rpcErrorStatus(message: string): number {
  if (
    message.includes("Not authenticated") ||
    message.includes("Not authorized") ||
    message.includes("Unauthorized")
  ) {
    return 401;
  }
  if (
    message.includes("Not a member") ||
    message.includes("Not a participant") ||
    message.includes("Cannot message this user") ||
    message.includes("DM_DIRECT_ACCESS_DENIED") ||
    message.includes("DM_STRANGER_LIMIT_REACHED") ||
    message.includes("DM_IMAGE_DIRECT_ONLY") ||
    message.includes("DM_IMAGE_RESERVATION_LIMIT") ||
    message.includes("DM_IMAGE_RESERVATION_EXPIRED") ||
    message.includes("DM_IMAGE_CLIENT_ID_CONFLICT")
  ) {
    return 403;
  }
  if (
    message.includes("DM_IMAGE_UNSUPPORTED_FORMAT") ||
    message.includes("DM_IMAGE_OBJECT_NOT_READY") ||
    message.includes("Missing ") ||
    message.includes("Invalid ")
  ) {
    return 400;
  }
  return 500;
}

export function rpcMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Request failed";
}
