import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ECHO_ANDROID_ALERTS_CHANNEL_DESCRIPTION,
  ECHO_ANDROID_ALERTS_CHANNEL_ID,
  ECHO_ANDROID_ALERTS_CHANNEL_ID_V1,
  ECHO_ANDROID_ALERTS_CHANNEL_ID_V2,
  ECHO_ANDROID_ALERTS_CHANNEL_IMPORTANCE,
  ECHO_ANDROID_ALERTS_CHANNEL_NAME,
} from "./androidPushAlertChannel";
import {
  androidAlertChannelAfterTokenUpsert,
  androidAlertsChannelForPush,
  androidAlertsChannelIdForGeneration,
  buildAndroidNotificationAndDataConfig,
  ECHO_ANDROID_ALERTS_CHANNEL_ID as EDGE_DEFAULT_CHANNEL_ID,
  ECHO_ANDROID_ALERTS_CHANNEL_ID_V1 as EDGE_CHANNEL_ID_V1,
  ECHO_ANDROID_ALERTS_CHANNEL_ID_V2 as EDGE_CHANNEL_ID_V2,
  resolveAndroidAlertsChannelGeneration,
} from "../../supabase/functions/_shared/push/androidNotificationDelivery.ts";
import { duoCommentPushPreview } from "../../supabase/functions/_shared/push/payloadBuilders.ts";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Android push alert channel", () => {
  it("uses echo_alerts_v2 HIGH channel constants aligned with the Edge v2 id", () => {
    expect(ECHO_ANDROID_ALERTS_CHANNEL_ID_V1).toBe("echo_alerts_v1");
    expect(ECHO_ANDROID_ALERTS_CHANNEL_ID_V2).toBe("echo_alerts_v2");
    expect(ECHO_ANDROID_ALERTS_CHANNEL_ID).toBe("echo_alerts_v2");
    expect(EDGE_CHANNEL_ID_V1).toBe(ECHO_ANDROID_ALERTS_CHANNEL_ID_V1);
    expect(EDGE_CHANNEL_ID_V2).toBe(ECHO_ANDROID_ALERTS_CHANNEL_ID_V2);
    expect(EDGE_DEFAULT_CHANNEL_ID).toBe("echo_alerts_v1");
    expect(ECHO_ANDROID_ALERTS_CHANNEL_NAME).toBe("EchoToo Alerts");
    expect(ECHO_ANDROID_ALERTS_CHANNEL_IMPORTANCE).toBe(4);
    expect(ECHO_ANDROID_ALERTS_CHANNEL_DESCRIPTION.length).toBeGreaterThan(0);
  });

  it("selects v1 unless the Android row explicitly says echo_alerts_v2", () => {
    expect(buildAndroidNotificationAndDataConfig()).toEqual({
      priority: "HIGH",
      notification: {
        channel_id: "echo_alerts_v1",
        sound: "default",
      },
    });
    expect(buildAndroidNotificationAndDataConfig("v2")).toEqual({
      priority: "HIGH",
      notification: {
        channel_id: "echo_alerts_v2",
        sound: "default",
      },
    });
    expect(androidAlertsChannelIdForGeneration("v1")).toBe("echo_alerts_v1");
    expect(androidAlertsChannelIdForGeneration("v2")).toBe("echo_alerts_v2");

    expect(resolveAndroidAlertsChannelGeneration("android", null)).toBe("v1");
    expect(resolveAndroidAlertsChannelGeneration("android", undefined)).toBe("v1");
    expect(resolveAndroidAlertsChannelGeneration("android", "")).toBe("v1");
    expect(resolveAndroidAlertsChannelGeneration("android", "echo_alerts_v1")).toBe(
      "v1"
    );
    expect(resolveAndroidAlertsChannelGeneration("android", "miscellaneous")).toBe(
      "v1"
    );
    expect(
      resolveAndroidAlertsChannelGeneration("android", "echo_alerts_v2")
    ).toBe("v2");
    expect(
      resolveAndroidAlertsChannelGeneration("ios", "echo_alerts_v2")
    ).toBe("v1");

    const v2 = "echo_alerts_v2";
    expect(
      androidAlertsChannelForPush({
        platform: "android",
        eventType: "dm_message",
        storedChannel: v2,
      })
    ).toBe("v2");
    expect(
      androidAlertsChannelForPush({
        platform: "android",
        eventType: "open_plan_request",
        storedChannel: v2,
      })
    ).toBe("v2");
    expect(
      androidAlertsChannelForPush({
        platform: "android",
        eventType: "group_up_request",
        storedChannel: v2,
      })
    ).toBe("v2");
    expect(
      androidAlertsChannelForPush({
        platform: "android",
        eventType: "dm_message",
        storedChannel: null,
      })
    ).toBe("v1");
    for (const eventType of [
      "event_reminder",
      "followed_post",
      "invite",
      "admin_campaign",
      "group_message",
      "group_up_request_accepted",
    ]) {
      expect(
        androidAlertsChannelForPush({
          platform: "android",
          eventType,
          storedChannel: v2,
        })
      ).toBe("v1");
    }
    expect(
      androidAlertsChannelForPush({
        platform: "ios",
        eventType: "dm_message",
        storedChannel: v2,
      })
    ).toBe("v1");
  });

  it("builds a Duo comment preview only from a duo shared_post note", () => {
    expect(
      duoCommentPushPreview({
        messageKind: "shared_post",
        origin: "duo",
        note: "  See you at the gate  ",
      })
    ).toBe("See you at the gate");
    expect(
      duoCommentPushPreview({
        messageKind: "shared_post",
        origin: "duo",
        note: "",
      })
    ).toBeNull();
    expect(
      duoCommentPushPreview({
        messageKind: "text",
        origin: "duo",
        note: "hello",
      })
    ).toBeNull();
    expect(
      duoCommentPushPreview({
        messageKind: "shared_post",
        origin: null,
        note: "hello",
      })
    ).toBeNull();
    const long = "a".repeat(240);
    expect(
      duoCommentPushPreview({
        messageKind: "shared_post",
        origin: "duo",
        note: long,
      })?.length
    ).toBe(200);
    const dm = read("supabase/functions/send-dm-push/index.ts");
    expect(dm).toContain("duoCommentPushPreview");
    expect(dm).toContain('.is("left_at", null)');
    expect(dm).toContain("skipped_muted");
    expect(dm).not.toContain("console.log(preview");
    expect(dm).not.toContain("console.log(trayBody");
  });

  it("keeps v2 for the same token and clears it when the token is replaced", () => {
    expect(
      androidAlertChannelAfterTokenUpsert({
        previousToken: "token-a",
        previousChannel: "echo_alerts_v2",
        nextToken: "token-a",
        channelIncluded: false,
      })
    ).toBe("echo_alerts_v2");
    expect(
      androidAlertChannelAfterTokenUpsert({
        previousToken: "token-a",
        previousChannel: "echo_alerts_v2",
        nextToken: "token-b",
        channelIncluded: false,
      })
    ).toBeNull();
    expect(
      androidAlertChannelAfterTokenUpsert({
        previousToken: "token-a",
        previousChannel: "echo_alerts_v2",
        nextToken: "token-b",
        channelIncluded: true,
        includedChannel: "echo_alerts_v2",
      })
    ).toBeNull();
    expect(
      androidAlertChannelAfterTokenUpsert({
        previousToken: null,
        previousChannel: null,
        nextToken: "token-a",
        channelIncluded: false,
      })
    ).toBeNull();
  });

  it("shared fcm.ts wires android config only for notification_and_data", () => {
    const fcm = read("supabase/functions/_shared/push/fcm.ts");
    expect(fcm).toContain("buildAndroidNotificationAndDataConfig");
    expect(fcm).toContain('androidDelivery === "notification_and_data"');
    expect(fcm).toContain("buildAndroidNotificationAndDataConfig(");
    expect(fcm).toContain('options?.androidAlertsChannel ?? "v1"');
    // data_only path keeps priority HIGH without channel helper
    expect(fcm).toMatch(
      /androidDelivery === "notification_and_data"[\s\S]*?buildAndroidNotificationAndDataConfig\([\s\S]*?android:\s*\{\s*priority:\s*"HIGH"/
    );
    // iOS still uses apns sound default and is branched separately
    expect(fcm).toContain('sound: "default"');
    expect(fcm).toContain('platform === "ios"');
  });

  it("preserves top-level notification and data for notification_and_data", () => {
    const fcm = read("supabase/functions/_shared/push/fcm.ts");
    expect(fcm).toMatch(
      /androidDelivery === "notification_and_data"\s*\?\s*\{[\s\S]*?token: deviceToken,[\s\S]*?notification,[\s\S]*?android: buildAndroidNotificationAndDataConfig\(\s*options\?\.androidAlertsChannel \?\? "v1"\s*\),[\s\S]*?data: fcmData,/
    );
  });

  it("push senders use notification_and_data (inherit shared fcm)", () => {
    const senders = [
      "supabase/functions/send-invite-push/index.ts",
      "supabase/functions/send-post-push/index.ts",
      "supabase/functions/send-dm-push/index.ts",
      "supabase/functions/send-open-plan-request-push/index.ts",
      "supabase/functions/send-group-up-push/index.ts",
      "supabase/functions/send-comment-push/index.ts",
      "supabase/functions/send-saved-event-reminders/index.ts",
      "supabase/functions/send-admin-campaign-push/index.ts",
    ];
    for (const path of senders) {
      const src = read(path);
      expect(src).toContain('androidDelivery: "notification_and_data"');
    }
  });

  it("App mounts AndroidPushAlertChannelMount on native startup", () => {
    const app = read("src/App.tsx");
    expect(app).toContain("AndroidPushAlertChannelMount");
    expect(app).toContain(
      "{isNativeApp() && <AndroidPushAlertChannelMount />}"
    );
    const mount = read("src/components/AndroidPushAlertChannelMount.tsx");
    expect(mount).toContain("ensureAndroidPushAlertChannel");
    expect(mount).toContain('Capacitor.getPlatform() !== "android"');
    const lib = read("src/lib/androidPushAlertChannel.ts");
    expect(lib).toContain("createChannel");
    expect(lib).toContain("listChannels");
    expect(lib).toContain("existingIds.has(id)");
    expect(lib).toContain("ECHO_ANDROID_ALERTS_CHANNEL_ID_V1");
    expect(lib).toContain("ECHO_ANDROID_ALERTS_CHANNEL_ID_V2");
    expect(lib).toContain("importance: ECHO_ANDROID_ALERTS_CHANNEL_IMPORTANCE");
    expect(lib).not.toMatch(/sound:\s*["']/);
    expect(lib).not.toContain("deleteChannel");
    expect(lib).toContain("vibration: true");
  });

  it("does not point the channel at a missing raw sound resource", () => {
    const lib = read("src/lib/androidPushAlertChannel.ts");
    expect(lib).toContain("/raw/");
    expect(lib).not.toContain('sound: "default"');
    const native = read(
      "android/app/src/main/java/com/experience/app/EchoTooAlertChannel.java"
    );
    expect(native).toContain("IMPORTANCE_HIGH");
    expect(native).toContain('CHANNEL_ID_V1 = "echo_alerts_v1"');
    expect(native).toContain('CHANNEL_ID_V2 = "echo_alerts_v2"');
    expect(native).toContain("enableVibration(true)");
    expect(native).not.toContain("setSound");
    expect(native).toContain("getNotificationChannel(channelId) != null) return");
    expect(native).toContain("createHighIfAbsent(manager, CHANNEL_ID_V1)");
    expect(native).toContain("createHighIfAbsent(manager, CHANNEL_ID_V2)");
    expect(native).not.toContain("deleteNotificationChannel");
  });

  it("creates v2 at process start and does not route by device version", () => {
    const manifest = read("android/app/src/main/AndroidManifest.xml");
    expect(manifest).toContain('android:name=".EchoTooApplication"');
    const app = read(
      "android/app/src/main/java/com/experience/app/EchoTooApplication.java"
    );
    expect(app).toContain("EchoTooAlertChannel.ensure(this)");
    const edge = read(
      "supabase/functions/_shared/push/androidNotificationDelivery.ts"
    );
    expect(edge).toContain('ECHO_ANDROID_ALERTS_CHANNEL_ID_V1 = "echo_alerts_v1"');
    expect(edge).toContain('ECHO_ANDROID_ALERTS_CHANNEL_ID_V2 = "echo_alerts_v2"');
    expect(edge).toContain(
      "ECHO_ANDROID_ALERTS_CHANNEL_ID = ECHO_ANDROID_ALERTS_CHANNEL_ID_V1"
    );
    expect(edge).toContain('generation: AndroidAlertsChannelGeneration = "v1"');
    expect(edge).toContain("resolveAndroidAlertsChannelGeneration");
    const devices = read("supabase/functions/_shared/push/recipientDevices.ts");
    expect(devices).toContain(
      '.select("token, user_id, platform, android_alert_channel")'
    );
    expect(devices).not.toContain("app_version");
    const sender = read("supabase/functions/_shared/push/sendPushToUsers.ts");
    expect(sender).toContain("androidAlertsChannelForPush");
    expect(sender).toContain("eventType: options.data.type");
    const migration = read(
      "supabase/migrations/20261125120000_push_devices_android_alert_channel.sql"
    );
    expect(migration).toContain(
      "ADD COLUMN IF NOT EXISTS android_alert_channel text;"
    );
    expect(migration).not.toContain("DEFAULT");
    expect(migration).toContain("NEW.token IS DISTINCT FROM OLD.token");
    expect(migration).toContain("NEW.android_alert_channel := NULL");
    expect(migration).not.toContain("UNIQUE");
    expect(migration).not.toContain("POLICY");
    const legacy = read("supabase/migrations/20260419180000_push_devices.sql");
    expect(legacy).not.toContain("android_alert_channel");
    const upsert = read("src/api/services/pushDevices.ts");
    const upsertPayload = upsert.slice(
      upsert.indexOf("supabase.from(\"push_devices\").upsert("),
      upsert.indexOf("onConflict:")
    );
    expect(upsert).toContain('onConflict: "user_id,platform"');
    expect(upsertPayload).not.toContain("android_alert_channel");
    expect(upsert).toContain('.eq("token", trimmedToken)');
    expect(upsert).toContain('.eq("platform", "android")');
    expect(upsert).toContain("sessionUserId !== trimmedUserId");
    const registration = read("src/lib/explicitNativePushRegistration.ts");
    expect(registration).toContain("ensureAndroidPushAlertChannel()");
    expect(registration).toContain("recordAndroidAlertChannelV2ForToken");
    expect(registration).toContain('upsertPushDevice(token, "ios", authUserId)');
    const channel = read("src/lib/androidPushAlertChannel.ts");
    expect(channel).toContain("confirmed?.has(ECHO_ANDROID_ALERTS_CHANNEL_ID_V2)");
    expect(channel).not.toContain("deleteChannel");
  });

  it("keeps foreground OS presentation suppressed", () => {
    const config = read("capacitor.config.ts");
    expect(config).toContain("presentationOptions: []");
    const ios = read("ios/App/App/AppDelegate.swift");
    expect(ios).toContain("completionHandler([])");
    const bridge = read("src/components/notifications/NativePushForegroundBridge.tsx");
    expect(bridge).toContain("shouldSuppressForegroundBannerForActiveThread");
    expect(bridge).toContain("pushNotificationReceived");
  });

  it("does not alter mute, duo-comment, or request-attention logic", () => {
    const dm = read("supabase/functions/send-dm-push/index.ts");
    expect(dm).toContain("skipped_muted");
    expect(dm).toContain("notifications_muted");
    expect(dm).toContain('androidDelivery: "notification_and_data"');
    const duo = read("supabase/migrations/20261124120000_duo_comment_push_drain.sql");
    expect(duo).toContain("p_duo_comment");
    expect(duo).toContain("Sent you a Duo comment");
    const channel = read("src/lib/androidPushAlertChannel.ts");
    expect(channel).not.toContain("requestsAttention");
    expect(channel).not.toContain("unread");
  });
});
