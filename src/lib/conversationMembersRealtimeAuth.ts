import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabaseClient";

/**
 * Confirms the Supabase session belongs to the viewer, then installs that
 * access token on the shared Realtime socket. Does not subscribe and does
 * not poll. Callers subscribe only after this returns true.
 */
export async function authorizeConversationMembersRealtime(
  expectedUserId: string,
  isCurrent: () => boolean
): Promise<boolean> {
  const expected = expectedUserId.trim();
  if (!expected || !isCurrent()) return false;

  const first = await readMatchingAccessToken(expected);
  if (!first || !isCurrent()) return false;

  await supabase.realtime.setAuth(first);
  if (!isCurrent()) {
    await releaseTokenIfViewerChanged(expected);
    return false;
  }

  const second = await readMatchingAccessToken(expected);
  if (!isCurrent() || !second) {
    await releaseTokenIfViewerChanged(expected);
    return false;
  }

  if (second !== first) {
    await supabase.realtime.setAuth(second);
    if (!isCurrent()) {
      await releaseTokenIfViewerChanged(expected);
      return false;
    }
  }

  return true;
}

/**
 * One membership subscription for the current viewer.
 * A missing session is skipped. A later sign-in or token refresh can start
 * it through the auth listener, without a retry loop.
 */
export type RealtimeSubscribeHooks = {
  /** Remove the current channel and subscribe once more. Ignored while a replace is in flight. */
  requestReplace: () => void;
};

export function watchConversationMembersRealtime(options: {
  expectedUserId: string;
  isCurrent: () => boolean;
  subscribe: (hooks?: RealtimeSubscribeHooks) => RealtimeChannel;
}): () => void {
  const expected = options.expectedUserId.trim();
  let stopped = false;
  let channel: RealtimeChannel | null = null;
  let inFlight = false;
  let rerun = false;
  let replacing = false;

  const live = () => !stopped && options.isCurrent();

  const requestReplace = () => {
    if (replacing || !live() || !channel) return;
    replacing = true;
    const previous = channel;
    channel = null;
    void supabase.removeChannel(previous).finally(() => {
      replacing = false;
      if (!live()) return;
      void attempt();
    });
  };

  const attempt = async () => {
    if (!live() || channel) return;
    if (inFlight) {
      rerun = true;
      return;
    }
    inFlight = true;
    let allowed = false;
    try {
      allowed = await authorizeConversationMembersRealtime(expected, live);
    } finally {
      inFlight = false;
    }
    if (!live()) return;
    if (!allowed) {
      if (rerun) {
        rerun = false;
        void attempt();
      }
      return;
    }
    if (channel) return;
    channel = options.subscribe({ requestReplace });
  };

  void attempt();

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((event, session) => {
    if (
      event !== "SIGNED_IN" &&
      event !== "INITIAL_SESSION" &&
      event !== "TOKEN_REFRESHED" &&
      event !== "USER_UPDATED"
    ) {
      return;
    }
    if (session?.user?.id !== expected) return;
    const token = session.access_token?.trim() ?? "";
    queueMicrotask(() => {
      if (!live()) return;
      if (channel) {
        if (token) void supabase.realtime.setAuth(token);
        return;
      }
      void attempt();
    });
  });

  return () => {
    stopped = true;
    subscription.unsubscribe();
    if (channel) {
      void supabase.removeChannel(channel);
      channel = null;
    }
  };
}

async function readMatchingAccessToken(
  expectedUserId: string
): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  const userId = session?.user?.id ?? "";
  const token = session?.access_token?.trim() ?? "";
  if (!token || userId !== expectedUserId) return null;
  return token;
}

async function releaseTokenIfViewerChanged(
  expectedUserId: string
): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const sessionUser = data.session?.user?.id ?? null;
  if (sessionUser !== expectedUserId) {
    await supabase.realtime.setAuth();
  }
}
