import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const setAuth = vi.fn(async (_token?: string | null) => undefined);
const onAuthStateChange = vi.fn();
const removeChannel = vi.fn(async (_channel?: unknown) => "ok" as const);

vi.mock("./supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: () => getSession(),
      onAuthStateChange: (...args: unknown[]) => onAuthStateChange(...args),
    },
    realtime: {
      setAuth: (token?: string | null) => setAuth(token),
    },
    removeChannel: (channel: unknown) => removeChannel(channel),
  },
}));

import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  authorizeConversationMembersRealtime,
  watchConversationMembersRealtime,
} from "./conversationMembersRealtimeAuth";

type Session = {
  user: { id: string };
  access_token: string;
} | null;

function sessionOf(userId: string, token: string): Session {
  return { user: { id: userId }, access_token: token };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("conversation member realtime auth", () => {
  let authListener:
    | ((event: string, session: Session) => void)
    | null = null;

  beforeEach(() => {
    getSession.mockReset();
    setAuth.mockClear();
    removeChannel.mockClear();
    authListener = null;
    onAuthStateChange.mockImplementation((listener: typeof authListener) => {
      authListener = listener;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
  });

  it("sets the matching access token before the caller subscribes", async () => {
    getSession.mockResolvedValue({
      data: { session: sessionOf("user-a", "token-a") },
    });
    const order: string[] = [];
    setAuth.mockImplementation(async () => {
      order.push("setAuth");
    });

    const allowed = await authorizeConversationMembersRealtime(
      "user-a",
      () => true
    );

    expect(allowed).toBe(true);
    expect(setAuth).toHaveBeenCalledWith("token-a");
    order.push("subscribe");
    expect(order).toEqual(["setAuth", "subscribe"]);
  });

  it("does not subscribe when the session user differs from the expected user", async () => {
    getSession.mockResolvedValue({
      data: { session: sessionOf("user-b", "token-b") },
    });
    const subscribe = vi.fn();

    const stop = watchConversationMembersRealtime({
      expectedUserId: "user-a",
      isCurrent: () => true,
      subscribe,
    });
    await flush();

    expect(setAuth).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    stop();
  });

  it("does not subscribe when the session or token is absent", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    const subscribe = vi.fn();

    const stop = watchConversationMembersRealtime({
      expectedUserId: "user-a",
      isCurrent: () => true,
      subscribe,
    });
    await flush();

    expect(subscribe).not.toHaveBeenCalled();
    expect(setAuth).not.toHaveBeenCalled();
    stop();
  });

  it("does not subscribe if logout wins the session read", async () => {
    const pending = deferred<{ data: { session: Session } }>();
    getSession.mockReturnValue(pending.promise);
    let current = true;
    const subscribe = vi.fn();

    const stop = watchConversationMembersRealtime({
      expectedUserId: "user-a",
      isCurrent: () => current,
      subscribe,
    });
    current = false;
    pending.resolve({ data: { session: sessionOf("user-a", "token-a") } });
    await flush();

    expect(setAuth).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    stop();
  });

  it("drops a token installed for an account that is no longer current", async () => {
    const first = deferred<{ data: { session: Session } }>();
    const second = deferred<{ data: { session: Session } }>();
    getSession
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockResolvedValue({ data: { session: sessionOf("user-b", "token-b") } });
    const subscribe = vi.fn();

    const stop = watchConversationMembersRealtime({
      expectedUserId: "user-a",
      isCurrent: () => true,
      subscribe,
    });
    first.resolve({ data: { session: sessionOf("user-a", "token-a") } });
    await flush();
    second.resolve({ data: { session: sessionOf("user-b", "token-b") } });
    await flush();

    expect(setAuth).toHaveBeenNthCalledWith(1, "token-a");
    expect(setAuth).toHaveBeenLastCalledWith(undefined);
    expect(subscribe).not.toHaveBeenCalled();
    stop();
  });

  it("subscribes once after a later matching session, and refreshes that token in place", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    const channel = { topic: "dm-unread:user-a" } as RealtimeChannel;
    const subscribe = vi.fn(() => channel);

    const stop = watchConversationMembersRealtime({
      expectedUserId: "user-a",
      isCurrent: () => true,
      subscribe,
    });
    await flush();
    expect(subscribe).not.toHaveBeenCalled();

    getSession.mockResolvedValue({
      data: { session: sessionOf("user-a", "token-a") },
    });
    authListener?.("SIGNED_IN", sessionOf("user-a", "token-a"));
    await flush();

    expect(setAuth).toHaveBeenCalledWith("token-a");
    expect(subscribe).toHaveBeenCalledTimes(1);

    authListener?.("TOKEN_REFRESHED", sessionOf("user-a", "token-a-2"));
    await flush();

    expect(setAuth).toHaveBeenCalledWith("token-a-2");
    expect(subscribe).toHaveBeenCalledTimes(1);
    stop();
    expect(removeChannel).toHaveBeenCalledWith(channel);
  });

  it("does not poll or subscribe notifications and message inserts through this gate", () => {
    const helper = readFileSync(
      join(process.cwd(), "src/lib/conversationMembersRealtimeAuth.ts"),
      "utf8"
    );
    expect(helper).not.toContain("setInterval");
    expect(helper).not.toContain("notifications");
    expect(helper).not.toContain('table: "messages"');

    const messages = readFileSync(
      join(process.cwd(), "src/hooks/useDirectConversationRealtime.ts"),
      "utf8"
    );
    expect(messages).toContain('table: "messages"');
    expect(messages).toContain("filter: `conversation_id=eq.${id}`");
    expect(messages).not.toContain("conversationMembersRealtimeAuth");

    const activities = readFileSync(
      join(process.cwd(), "src/hooks/useMessagesActivitiesAttention.ts"),
      "utf8"
    );
    expect(activities).toContain('table: "notifications"');
    expect(activities).toContain("filter: `user_id=eq.${me}`");
    expect(activities).not.toContain("conversationMembersRealtimeAuth");

    const notificationList = readFileSync(
      join(process.cwd(), "src/components/notifications/NotificationList.tsx"),
      "utf8"
    );
    expect(notificationList).toContain("const filter = `user_id=eq.${userId}`");
    expect(notificationList).toContain('table: "notifications"');
    expect(notificationList).not.toContain("conversationMembersRealtimeAuth");

    for (const relative of [
      "src/hooks/useMessagesUnreadRealtime.ts",
      "src/hooks/useMessagesInboxRealtime.ts",
      "src/pages/messages/DirectMessagePage.tsx",
    ]) {
      const source = readFileSync(join(process.cwd(), relative), "utf8");
      expect(source).toContain("watchConversationMembersRealtime");
      expect(source).toContain("filter: `user_id=eq.${me}`");
      expect(source).toContain('table: "conversation_members"');
    }

    const inbox = readFileSync(
      join(process.cwd(), "src/hooks/useMessagesInboxRealtime.ts"),
      "utf8"
    );
    expect(inbox).toContain("onMemberUnreadRef.current(conversationId, unread)");
    expect(inbox).toContain('table: "conversations"');
  });
});
