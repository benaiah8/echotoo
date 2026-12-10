import { beforeEach, describe, expect, it, vi } from "vitest";

type FakeChannel = {
  on: ReturnType<typeof vi.fn>;
  subscribe: ReturnType<typeof vi.fn>;
  emit: (status: string) => void;
};

const getSession = vi.fn();
const setAuth = vi.fn(async (_token?: string | null) => undefined);
const onAuthStateChange = vi.fn();
const removeChannel = vi.fn(async (_channel?: unknown) => "ok" as const);
const channelFactory = vi.fn<(name: string) => FakeChannel>();
const fetchSnap = vi.fn(async (..._args: unknown[]) => null);

vi.mock("./supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: () => getSession(),
      onAuthStateChange: (...args: unknown[]) => onAuthStateChange(...args),
    },
    realtime: {
      setAuth: (token?: string | null) => setAuth(token),
    },
    channel: (name: string) => channelFactory(name),
    removeChannel: (channel: unknown) => removeChannel(channel),
  },
}));

vi.mock("../api/queries/fetchPostEngagementSnapshot", () => ({
  fetchPostEngagementSnapshot: (...args: unknown[]) => fetchSnap(...args),
}));

import {
  shouldHandlePostsUpdate,
  startPostEngagementRealtime,
  stopPostEngagementRealtime,
} from "./postEngagementRealtime";

type Session = { user: { id: string }; access_token: string };

function sessionOf(userId: string, token: string): Session {
  return { user: { id: userId }, access_token: token };
}

function createChannel(): FakeChannel {
  let report: ((status: string) => void) | null = null;
  const channel: FakeChannel = {
    on: vi.fn(() => channel),
    subscribe: vi.fn((cb: (status: string) => void) => {
      report = cb;
      return channel;
    }),
    emit: (status: string) => report?.(status),
  };
  return channel;
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("post engagement realtime lifecycle", () => {
  let authListener: ((event: string, session: Session | null) => void) | null =
    null;
  const channels: FakeChannel[] = [];

  beforeEach(() => {
    stopPostEngagementRealtime();
    channels.length = 0;
    getSession.mockReset();
    setAuth.mockClear();
    removeChannel.mockClear();
    channelFactory.mockReset();
    fetchSnap.mockClear();
    authListener = null;
    getSession.mockResolvedValue({
      data: { session: sessionOf("user-a", "token-a") },
    });
    onAuthStateChange.mockImplementation((listener: typeof authListener) => {
      authListener = listener;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    channelFactory.mockImplementation(() => {
      const channel = createChannel();
      channels.push(channel);
      return channel;
    });
  });

  it("sets the viewer token before the single engagement channel subscribes", async () => {
    const order: string[] = [];
    setAuth.mockImplementation(async () => {
      order.push("setAuth");
    });
    channelFactory.mockImplementation(() => {
      order.push("channel");
      const channel = createChannel();
      channels.push(channel);
      return channel;
    });

    startPostEngagementRealtime("user-a");
    await flush();

    expect(order[0]).toBe("setAuth");
    expect(order).toContain("channel");
    expect(channelFactory).toHaveBeenCalledTimes(1);
    expect(channelFactory).toHaveBeenCalledWith("post-engagement-sync");
  });

  it("recovers a failed join with the current token, then replaces the channel once", async () => {
    startPostEngagementRealtime("user-a");
    await flush();
    expect(channels).toHaveLength(1);

    channels[0]!.emit("CHANNEL_ERROR");
    await flush();
    expect(channelFactory).toHaveBeenCalledTimes(1);
    expect(setAuth).toHaveBeenCalledWith("token-a");
    expect(removeChannel).not.toHaveBeenCalled();

    channels[0]!.emit("CHANNEL_ERROR");
    await flush();
    expect(removeChannel).toHaveBeenCalledTimes(1);
    expect(channelFactory).toHaveBeenCalledTimes(2);

    channels[1]!.emit("TIMED_OUT");
    channels[1]!.emit("CLOSED");
    await flush();
    expect(channelFactory).toHaveBeenCalledTimes(2);
  });

  it("refreshes the token in place and reconciles one known post after subscribe", async () => {
    startPostEngagementRealtime("user-a");
    await flush();

    const insert = channels[0]!.on.mock.calls.find(
      (call) => call[1]?.table === "post_likes" && call[1]?.event === "INSERT"
    );
    expect(insert).toBeTruthy();
    insert?.[2]({ new: { post_id: "post-1" }, old: null, eventType: "INSERT" });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(fetchSnap).toHaveBeenCalledWith("post-1", "user-a");
    fetchSnap.mockClear();

    channels[0]!.emit("CHANNEL_ERROR");
    channels[0]!.emit("SUBSCRIBED");
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchSnap).toHaveBeenCalledTimes(1);
    expect(fetchSnap).toHaveBeenCalledWith("post-1", "user-a");

    authListener?.("TOKEN_REFRESHED", sessionOf("user-a", "token-a-2"));
    await flush();
    expect(setAuth).toHaveBeenCalledWith("token-a-2");
    expect(channelFactory).toHaveBeenCalledTimes(1);
  });

  it("stops the previous viewer before subscribing the next one", async () => {
    startPostEngagementRealtime("user-a");
    await flush();
    const first = channels[0];

    getSession.mockResolvedValue({
      data: { session: sessionOf("user-b", "token-b") },
    });
    startPostEngagementRealtime("user-b");
    await flush();

    expect(removeChannel).toHaveBeenCalledWith(first);
    expect(channelFactory).toHaveBeenCalledTimes(2);
    expect(setAuth).toHaveBeenCalledWith("token-b");
  });

  it("removes the channel on cleanup and does not keep it across a later start", async () => {
    startPostEngagementRealtime("user-a");
    await flush();
    const first = channels[0];
    stopPostEngagementRealtime();
    expect(removeChannel).toHaveBeenCalledWith(first);

    startPostEngagementRealtime("user-a");
    await flush();
    expect(channelFactory).toHaveBeenCalledTimes(2);
    stopPostEngagementRealtime();
    expect(removeChannel).toHaveBeenCalledTimes(2);
  });

  it("treats a posts.like_count change as an engagement refresh", () => {
    expect(
      shouldHandlePostsUpdate({
        new: { id: "post-1", like_count: 2 },
        old: { id: "post-1", like_count: 1 },
      } as never)
    ).toBe(true);
    expect(
      shouldHandlePostsUpdate({
        new: { id: "post-1", like_count: 1, caption: "edited" },
        old: { id: "post-1", like_count: 1, caption: "before" },
      } as never)
    ).toBe(false);
  });
});
