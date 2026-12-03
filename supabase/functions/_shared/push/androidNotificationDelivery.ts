/**
 * Pure Android FCM helpers for `notification_and_data` delivery.
 * Keep free of Deno/npm imports so vitest can import for unit tests.
 *
 * echo_alerts_v2 is selected only when the push_devices row for this token
 * explicitly stores that id. Every other Android row stays on echo_alerts_v1.
 */

/** Legacy channel. Default for NULL, omitted, and unrecognized capability values. */
export const ECHO_ANDROID_ALERTS_CHANNEL_ID_V1 = "echo_alerts_v1";

/** Must match client `ECHO_ANDROID_ALERTS_CHANNEL_ID_V2`. */
export const ECHO_ANDROID_ALERTS_CHANNEL_ID_V2 = "echo_alerts_v2";

/** Channel id used when the device row does not explicitly say v2. */
export const ECHO_ANDROID_ALERTS_CHANNEL_ID = ECHO_ANDROID_ALERTS_CHANNEL_ID_V1;

export type AndroidAlertsChannelGeneration = "v1" | "v2";

export type AndroidNotificationAndDataConfig = {
  priority: "HIGH";
  notification: {
    channel_id: string;
    sound: string;
  };
};

export function androidAlertsChannelIdForGeneration(
  generation: AndroidAlertsChannelGeneration
): string {
  return generation === "v2"
    ? ECHO_ANDROID_ALERTS_CHANNEL_ID_V2
    : ECHO_ANDROID_ALERTS_CHANNEL_ID_V1;
}

/**
 * Inbox events that may use the heads-up channel. Matched on FCM `data.type`,
 * not on title or body text.
 * Direct messages include Duo comments, mutual Duo matches, and incoming DM
 * requests, which are all delivered as `dm_message`.
 */
export const ANDROID_INBOX_HEADS_UP_EVENT_TYPES = [
  "dm_message",
  "open_plan_request",
  "group_up_request",
] as const;

export function isAndroidInboxHeadsUpEvent(
  eventType: string | null | undefined
): boolean {
  const type = (eventType ?? "").trim();
  return (ANDROID_INBOX_HEADS_UP_EVENT_TYPES as readonly string[]).includes(
    type
  );
}

/**
 * v2 only for an inbox event on an Android row that explicitly stored
 * echo_alerts_v2. Reminders, activity, announcements, group chats, and
 * Group Up acceptances stay on v1. iOS does not use this channel.
 */
export function androidAlertsChannelForPush(input: {
  platform: "android" | "ios";
  eventType: string | null | undefined;
  storedChannel: string | null | undefined;
}): AndroidAlertsChannelGeneration {
  if (!isAndroidInboxHeadsUpEvent(input.eventType)) return "v1";
  return resolveAndroidAlertsChannelGeneration(
    input.platform,
    input.storedChannel
  );
}

/**
 * v2 only when this Android row's stored capability is exactly echo_alerts_v2.
 * iOS does not use the Android channel. NULL, blank, and unknown values stay on v1.
 */
export function resolveAndroidAlertsChannelGeneration(
  platform: "android" | "ios",
  storedChannel: string | null | undefined
): AndroidAlertsChannelGeneration {
  if (platform !== "android") return "v1";
  return storedChannel?.trim() === ECHO_ANDROID_ALERTS_CHANNEL_ID_V2
    ? "v2"
    : "v1";
}

/**
 * Result of a push_devices token upsert.
 * A changed token always drops the capability, including when the same
 * statement tried to set it. The client records v2 in a later update that
 * does not change the token. An omitted column on an unchanged token keeps
 * the previous value, so an older client cannot erase v2 for that token.
 */
export function androidAlertChannelAfterTokenUpsert(input: {
  previousToken: string | null;
  previousChannel: string | null;
  nextToken: string;
  channelIncluded: boolean;
  includedChannel?: string | null;
}): string | null {
  if (input.previousToken !== input.nextToken) return null;
  if (!input.channelIncluded) return input.previousChannel;
  const included = input.includedChannel?.trim() ?? "";
  return included || null;
}

/**
 * Android block for FCM HTTP v1 when sending notification + data.
 * Does not alter top-level `notification` or `data` maps.
 * Defaults to v1. Pass "v2" only for a row that explicitly stored it.
 */
export function buildAndroidNotificationAndDataConfig(
  generation: AndroidAlertsChannelGeneration = "v1"
): AndroidNotificationAndDataConfig {
  return {
    priority: "HIGH",
    notification: {
      channel_id: androidAlertsChannelIdForGeneration(generation),
      sound: "default",
    },
  };
}
