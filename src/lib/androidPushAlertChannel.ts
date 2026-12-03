/**
 * Android HIGH-importance push channels for FCM `notification_and_data`.
 * `echo_alerts_v2` must match Edge `ECHO_ANDROID_ALERTS_CHANNEL_ID_V2` in
 * supabase/functions/_shared/push/androidNotificationDelivery.ts.
 *
 * `echo_alerts_v1` is left as Android stored it. createChannel is called
 * only for an id that listChannels does not already return.
 *
 * Creating a channel does not request permission or register a push token.
 */

import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";

/** Legacy FCM channel. Existing installs may have it frozen below HIGH. */
export const ECHO_ANDROID_ALERTS_CHANNEL_ID_V1 = "echo_alerts_v1";

/** Heads-up channel. Unused by production FCM until the Edge helper is deployed. */
export const ECHO_ANDROID_ALERTS_CHANNEL_ID_V2 = "echo_alerts_v2";

/** Channel id the prepared Edge payload writes. */
export const ECHO_ANDROID_ALERTS_CHANNEL_ID = ECHO_ANDROID_ALERTS_CHANNEL_ID_V2;

export const ECHO_ANDROID_ALERTS_CHANNEL_NAME = "EchoToo Alerts";

export const ECHO_ANDROID_ALERTS_CHANNEL_DESCRIPTION =
  "Messages, invites, and activity alerts from EchoToo";

/**
 * Android NotificationManager.IMPORTANCE_HIGH.
 * Capacitor 8 passes this integer straight through to NotificationChannel.
 * 3 is IMPORTANCE_DEFAULT (shade only). 5 is IMPORTANCE_MAX.
 * Heads-up still depends on the device's channel settings.
 */
export const ECHO_ANDROID_ALERTS_CHANNEL_IMPORTANCE = 4 as const;

let ensureInFlight: Promise<boolean> | null = null;

async function listedChannelIds(): Promise<Set<string> | null> {
  try {
    const listed = await PushNotifications.listChannels();
    return new Set(
      (listed.channels ?? [])
        .map((channel) => channel.id)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    );
  } catch (err) {
    console.error(
      "[androidPushAlertChannel] listChannels failed:",
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

async function createChannelIfAbsent(
  existingIds: ReadonlySet<string>,
  id: string
): Promise<void> {
  if (existingIds.has(id)) return;
  // Do not pass `sound`. Capacitor 8 maps any sound string to
  // android.resource://<package>/raw/<name>. "default" is not a raw
  // resource, so the channel is created silent. Omitting sound keeps
  // the system default.
  await PushNotifications.createChannel({
    id,
    name: ECHO_ANDROID_ALERTS_CHANNEL_NAME,
    description: ECHO_ANDROID_ALERTS_CHANNEL_DESCRIPTION,
    importance: ECHO_ANDROID_ALERTS_CHANNEL_IMPORTANCE,
    vibration: true,
  });
}

/**
 * Idempotent: safe to call on every Android startup.
 * No-ops on iOS, web, and non-native platforms.
 * Does not delete or recreate a channel the user already has.
 * Returns true only when a later list includes echo_alerts_v2.
 */
export async function ensureAndroidPushAlertChannel(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  if (Capacitor.getPlatform() !== "android") return false;

  if (!ensureInFlight) {
    ensureInFlight = (async () => {
      const existingIds = await listedChannelIds();
      if (existingIds) {
        await createChannelIfAbsent(
          existingIds,
          ECHO_ANDROID_ALERTS_CHANNEL_ID_V1
        );
        await createChannelIfAbsent(
          existingIds,
          ECHO_ANDROID_ALERTS_CHANNEL_ID_V2
        );
      } else {
        // Unknown whether v1 is already user-managed. Do not call create on it.
        await createChannelIfAbsent(
          new Set(),
          ECHO_ANDROID_ALERTS_CHANNEL_ID_V2
        );
      }
      const confirmed = await listedChannelIds();
      return confirmed?.has(ECHO_ANDROID_ALERTS_CHANNEL_ID_V2) === true;
    })().finally(() => {
      ensureInFlight = null;
    });
  }

  try {
    return await ensureInFlight;
  } catch (err) {
    console.error(
      "[androidPushAlertChannel] createChannel failed:",
      err instanceof Error ? err.message : err
    );
    return false;
  }
}
