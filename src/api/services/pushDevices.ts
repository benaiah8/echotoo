import { supabase } from "../../lib/supabaseClient";
import { getViewerAuthUserId } from "./follows";

export type PushDevicePlatform = "ios" | "android";

/**
 * Upsert the current user's push token for one platform (one row per user per OS).
 * Pass `userId` when upserting from an async callback to avoid auth lookup races.
 */
export async function upsertPushDevice(
  token: string,
  platform: PushDevicePlatform,
  userId?: string
): Promise<{ error: Error | null }> {
  const resolvedUserId = userId ?? (await getViewerAuthUserId());
  if (!resolvedUserId) {
    return { error: new Error("Not authenticated") };
  }

  const trimmed = token.trim();
  if (!trimmed) {
    return { error: new Error("Empty push token") };
  }

  const { error } = await supabase.from("push_devices").upsert(
    {
      user_id: resolvedUserId,
      token: trimmed,
      platform,
    },
    { onConflict: "user_id,platform" }
  );

  if (error) {
    return { error: new Error(error.message) };
  }
  return { error: null };
}

/** Confirmed heads-up channel. Written only for the token that was just checked. */
export const ANDROID_ALERT_CHANNEL_V2 = "echo_alerts_v2";

/**
 * Mark the signed-in Android row v2 only when its stored token is this device's token.
 * Does not change the token. A different user, platform, or token matches zero rows.
 * Call only after echo_alerts_v2 has been listed on this device.
 */
export async function recordAndroidAlertChannelV2ForToken(
  token: string,
  userId: string
): Promise<{ recorded: boolean; error: Error | null }> {
  const trimmedToken = token.trim();
  const trimmedUserId = userId.trim();
  if (!trimmedToken || !trimmedUserId) {
    return { recorded: false, error: null };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const sessionUserId = session?.user?.id ?? "";
  if (sessionUserId !== trimmedUserId) {
    return { recorded: false, error: null };
  }

  const { data, error } = await supabase
    .from("push_devices")
    .update({ android_alert_channel: ANDROID_ALERT_CHANNEL_V2 })
    .eq("user_id", trimmedUserId)
    .eq("platform", "android")
    .eq("token", trimmedToken)
    .select("user_id");

  if (error) {
    return { recorded: false, error: new Error(error.message) };
  }
  return { recorded: (data?.length ?? 0) > 0, error: null };
}

/**
 * Remove all push device rows for the signed-in user (e.g. on logout).
 */
export async function deleteMyPushDevices(): Promise<{ error: Error | null }> {
  const userId = await getViewerAuthUserId();
  if (!userId) {
    return { error: null };
  }

  const { error } = await supabase
    .from("push_devices")
    .delete()
    .eq("user_id", userId);

  if (error) {
    return { error: new Error(error.message) };
  }
  return { error: null };
}
