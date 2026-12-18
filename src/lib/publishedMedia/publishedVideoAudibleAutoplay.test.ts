/**
 * Audible autoplay latch — preference vs browser permission + reconciliation.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  __resetPublishedVideoMutePreferenceForTests,
  getPublishedVideoPreferredMuted,
  isPublishedVideoAudiblePolicyDenial,
  resolveExplicitUnmuteDenialRecovery,
  resolvePublishedVideoAutoplayMutePlan,
  resolvePublishedVideoEffectiveMuted,
  resolvePublishedVideoElementMuted,
  setPublishedVideoSoundPreferenceMuted,
  shouldLatchAudibleAutoplayBlocked,
  shouldResetAudibleAutoplayBlocked,
  shouldSkipPublishedPlayReconciliation,
} from "../publishedMedia";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function notAllowed(): DOMException {
  return new DOMException(
    "play() failed because the user didn't interact with the document first.",
    "NotAllowedError",
  );
}

/** Minimal media mock that counts prohibited unmuted play attempts. */
function createPolicyVideo(options?: { allowUnmutedPlay?: boolean }) {
  let muted = true;
  let paused = true;
  let ended = false;
  let unmutedPlayAttempts = 0;
  let mutedPlayAttempts = 0;

  const video = {
    get muted() {
      return muted;
    },
    set muted(next: boolean) {
      muted = Boolean(next);
    },
    get paused() {
      return paused;
    },
    get ended() {
      return ended;
    },
    async play() {
      if (!muted) {
        unmutedPlayAttempts += 1;
        if (!options?.allowUnmutedPlay) {
          paused = true;
          throw notAllowed();
        }
      } else {
        mutedPlayAttempts += 1;
      }
      paused = false;
    },
    pause() {
      paused = true;
    },
    getUnmutedPlayAttempts: () => unmutedPlayAttempts,
    getMutedPlayAttempts: () => mutedPlayAttempts,
    setEnded(next: boolean) {
      ended = next;
    },
  };
  return video;
}

/**
 * Mirrors PublishedVideoPlayer tryPlayIfWanted mute + latch + skip rules
 * without mounting React (behavior-level contract).
 */
async function reconcilePlay(options: {
  video: ReturnType<typeof createPolicyVideo>;
  preferredMuted: boolean;
  audibleBlocked: { current: boolean };
  userWantsPlay: boolean;
  intent: "autoplay" | "manual";
  explicitManualPlay?: boolean;
}): Promise<"played" | "rejected" | "skipped"> {
  const {
    video,
    preferredMuted,
    audibleBlocked,
    userWantsPlay,
    intent,
    explicitManualPlay,
  } = options;
  if (!userWantsPlay) return "skipped";

  const mutePlan = resolvePublishedVideoAutoplayMutePlan({
    preferredMuted,
    audibleAutoplayBlocked: audibleBlocked.current,
    allowAudibleAttempt: Boolean(explicitManualPlay),
  });
  if (
    shouldSkipPublishedPlayReconciliation({
      userWantsPlay,
      videoPaused: video.paused,
      videoEnded: Boolean(video.ended),
      elementMuted: video.muted,
      effectiveMuted: mutePlan.initialMuted,
    })
  ) {
    return "played";
  }

  video.muted = mutePlan.initialMuted;
  try {
    await video.play();
    return "played";
  } catch (err) {
    if (
      shouldLatchAudibleAutoplayBlocked({
        playIntent: intent,
        attemptedUnmuted: !mutePlan.initialMuted,
        error: err,
      })
    ) {
      audibleBlocked.current = true;
    }
    if (
      mutePlan.allowMutedRetry ||
      isPublishedVideoAudiblePolicyDenial(err, !mutePlan.initialMuted)
    ) {
      video.muted = true;
      await video.play();
      return "played";
    }
    return "rejected";
  }
}

describe("resolvePublishedVideoEffectiveMuted", () => {
  it("muted preference always wins", () => {
    expect(
      resolvePublishedVideoEffectiveMuted({
        preferredMuted: true,
        audibleAutoplayBlocked: false,
      }),
    ).toBe(true);
  });

  it("audible block forces mute while preference stays sound-on", () => {
    expect(
      resolvePublishedVideoEffectiveMuted({
        preferredMuted: false,
        audibleAutoplayBlocked: true,
      }),
    ).toBe(true);
  });

  it("unmuted only when preference and permission allow", () => {
    expect(
      resolvePublishedVideoEffectiveMuted({
        preferredMuted: false,
        audibleAutoplayBlocked: false,
      }),
    ).toBe(false);
  });
});

describe("audible policy denial classification", () => {
  it("latches NotAllowed on unmuted autoplay attempt", () => {
    expect(
      shouldLatchAudibleAutoplayBlocked({
        playIntent: "autoplay",
        attemptedUnmuted: true,
        error: notAllowed(),
      }),
    ).toBe(true);
  });

  it("does not latch AbortError or already-muted failures", () => {
    expect(
      shouldLatchAudibleAutoplayBlocked({
        playIntent: "autoplay",
        attemptedUnmuted: true,
        error: new DOMException("aborted", "AbortError"),
      }),
    ).toBe(false);
    expect(
      shouldLatchAudibleAutoplayBlocked({
        playIntent: "autoplay",
        attemptedUnmuted: false,
        error: notAllowed(),
      }),
    ).toBe(false);
  });
});

describe("audible latch reset policy", () => {
  it("resets only on media-key, manual-play, and explicit-unmute", () => {
    expect(shouldResetAudibleAutoplayBlocked("media-key")).toBe(true);
    expect(shouldResetAudibleAutoplayBlocked("manual-play")).toBe(true);
    expect(shouldResetAudibleAutoplayBlocked("explicit-unmute")).toBe(true);
    expect(shouldResetAudibleAutoplayBlocked("visibility-hide")).toBe(false);
    expect(shouldResetAudibleAutoplayBlocked("idle-cleanup")).toBe(false);
    expect(shouldResetAudibleAutoplayBlocked("app-background")).toBe(false);
    expect(shouldResetAudibleAutoplayBlocked("handoff-latch")).toBe(false);
    expect(shouldResetAudibleAutoplayBlocked("muted-fallback-success")).toBe(
      false,
    );
  });
});

describe("autoplay mute plan + skip reconciliation", () => {
  it("muted autoplay plan has no unmuted retry", () => {
    const plan = resolvePublishedVideoAutoplayMutePlan({
      preferredMuted: true,
      audibleAutoplayBlocked: false,
      allowAudibleAttempt: false,
    });
    expect(plan.initialMuted).toBe(true);
    expect(plan.allowMutedRetry).toBe(false);
  });

  it("blocked audible uses muted plan without clearing preference contract", () => {
    const plan = resolvePublishedVideoAutoplayMutePlan({
      preferredMuted: false,
      audibleAutoplayBlocked: true,
      allowAudibleAttempt: false,
    });
    expect(plan.initialMuted).toBe(true);
    expect(plan.allowMutedRetry).toBe(false);
  });

  it("explicit audible attempt bypasses latch once", () => {
    const plan = resolvePublishedVideoAutoplayMutePlan({
      preferredMuted: false,
      audibleAutoplayBlocked: true,
      allowAudibleAttempt: true,
    });
    expect(plan.initialMuted).toBe(false);
    expect(plan.allowMutedRetry).toBe(true);
  });

  it("handoff respects snapshot mute OR audible block", () => {
    expect(
      resolvePublishedVideoAutoplayMutePlan({
        preferredMuted: false,
        audibleAutoplayBlocked: true,
        allowAudibleAttempt: false,
        fromHandoff: true,
        snapshotMuted: false,
      }).initialMuted,
    ).toBe(true);
    expect(
      resolvePublishedVideoAutoplayMutePlan({
        preferredMuted: false,
        audibleAutoplayBlocked: false,
        allowAudibleAttempt: false,
        fromHandoff: true,
        snapshotMuted: true,
      }).initialMuted,
    ).toBe(true);
  });

  it("skips play when already playing at permitted mute", () => {
    expect(
      shouldSkipPublishedPlayReconciliation({
        userWantsPlay: true,
        videoPaused: false,
        videoEnded: false,
        elementMuted: true,
        effectiveMuted: true,
      }),
    ).toBe(true);
    expect(
      shouldSkipPublishedPlayReconciliation({
        userWantsPlay: true,
        videoPaused: true,
        videoEnded: false,
        elementMuted: true,
        effectiveMuted: true,
      }),
    ).toBe(false);
  });
});

describe("behavior — preferred unmuted without activation", () => {
  beforeEach(() => {
    __resetPublishedVideoMutePreferenceForTests();
  });

  it("produces at most one unmuted attempt then latches; muted fallback succeeds", async () => {
    const video = createPolicyVideo();
    const audibleBlocked = { current: false };
    expect(getPublishedVideoPreferredMuted()).toBe(false);

    const first = await reconcilePlay({
      video,
      preferredMuted: false,
      audibleBlocked,
      userWantsPlay: true,
      intent: "autoplay",
    });
    expect(first).toBe("played");
    expect(video.getUnmutedPlayAttempts()).toBe(1);
    expect(video.getMutedPlayAttempts()).toBe(1);
    expect(audibleBlocked.current).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.paused).toBe(false);
    // Fallback must not poison preference.
    expect(getPublishedVideoPreferredMuted()).toBe(false);
  });

  it("playing/canplay re-entry does not repeat prohibited unmute", async () => {
    const video = createPolicyVideo();
    const audibleBlocked = { current: false };

    await reconcilePlay({
      video,
      preferredMuted: false,
      audibleBlocked,
      userWantsPlay: true,
      intent: "autoplay",
    });
    const afterFirst = video.getUnmutedPlayAttempts();

    for (let i = 0; i < 20; i += 1) {
      await reconcilePlay({
        video,
        preferredMuted: false,
        audibleBlocked,
        userWantsPlay: true,
        intent: "autoplay",
      });
    }

    expect(audibleBlocked.current).toBe(true);
    expect(video.getUnmutedPlayAttempts()).toBe(afterFirst);
    expect(video.muted).toBe(true);
    expect(video.paused).toBe(false);
  });

  it("visibility-style resume without gesture stays muted (latch preserved)", async () => {
    const video = createPolicyVideo();
    const audibleBlocked = { current: true };
    // Simulate tearDown then resume: paused again, latch kept.
    video.pause();
    video.muted = true;

    expect(shouldResetAudibleAutoplayBlocked("visibility-hide")).toBe(false);

    await reconcilePlay({
      video,
      preferredMuted: false,
      audibleBlocked,
      userWantsPlay: true,
      intent: "autoplay",
    });
    expect(video.getUnmutedPlayAttempts()).toBe(0);
    expect(video.getMutedPlayAttempts()).toBe(1);
    expect(audibleBlocked.current).toBe(true);
  });

  it("manual play can deliberately retry audio after clearing latch", async () => {
    const video = createPolicyVideo({ allowUnmutedPlay: true });
    const audibleBlocked = { current: true };
    video.pause();

    if (shouldResetAudibleAutoplayBlocked("manual-play")) {
      audibleBlocked.current = false;
    }

    const result = await reconcilePlay({
      video,
      preferredMuted: false,
      audibleBlocked,
      userWantsPlay: true,
      intent: "manual",
      explicitManualPlay: true,
    });
    expect(result).toBe("played");
    expect(video.getUnmutedPlayAttempts()).toBe(1);
    expect(video.muted).toBe(false);
    expect(audibleBlocked.current).toBe(false);
  });

  it("browser denial of explicit unmute restores muted + re-latches", () => {
    const recovery = resolveExplicitUnmuteDenialRecovery({
      preferUnmuted: true,
      elementMuted: false,
      elementPaused: true,
      wasPlayingBeforeUnmute: true,
    });
    expect(recovery.restoreMuted).toBe(true);
    expect(recovery.latchAudibleBlocked).toBe(true);
  });

  it("new item lifecycle resets latch; same-item does not via reset policy", () => {
    expect(shouldResetAudibleAutoplayBlocked("media-key")).toBe(true);
    expect(shouldResetAudibleAutoplayBlocked("handoff-latch")).toBe(false);
  });

  it("inactive element mute ignores UI sound preference", () => {
    expect(
      resolvePublishedVideoElementMuted({
        isActive: false,
        silenceWhenInactive: true,
        uiMuted: false,
        audibleAutoplayBlocked: false,
      }),
    ).toBe(true);
    expect(
      resolvePublishedVideoElementMuted({
        isActive: true,
        silenceWhenInactive: true,
        uiMuted: false,
        audibleAutoplayBlocked: true,
      }),
    ).toBe(true);
  });

  it("preference setter remains the only preference writer for sound", () => {
    setPublishedVideoSoundPreferenceMuted(false);
    expect(getPublishedVideoPreferredMuted()).toBe(false);
    // Simulate muted fallback — preference unchanged.
    expect(getPublishedVideoPreferredMuted()).toBe(false);
  });
});

describe("PublishedVideoPlayer wiring — audible autoplay latch", () => {
  const player = read("src/components/detail/PublishedVideoPlayer.tsx");

  it("keeps separate audible-block and total-reject latches", () => {
    expect(player).toContain("audibleAutoplayBlockedRef");
    expect(player).toContain("autoplayRejectedRef");
    expect(player).toContain("resolvePublishedVideoEffectiveMuted");
    expect(player).toContain("shouldSkipPublishedPlayReconciliation");
    expect(player).toContain("shouldLatchAudibleAutoplayBlocked");
  });

  it("does not clear audible latch on visibility hide or idle cleanup", () => {
    expect(player).toContain(
      "Do not clear audibleAutoplayBlockedRef — resume must stay muted if blocked.",
    );
    // Idle cleanup still clears total-reject; must not clear audible-block.
    const idleIdx = player.indexOf("if (cleanup.clearPlayIntent)");
    const idleEnd = player.indexOf(
      "}, [isActive, isWarm, item.key, pauseVideo, tearDownPlayback]);",
      idleIdx,
    );
    const idleSlice = player.slice(idleIdx, idleEnd);
    expect(idleSlice).toContain("autoplayRejectedRef.current = false");
    expect(idleSlice).not.toContain(
      "audibleAutoplayBlockedRef.current = false",
    );
    // App-background path clears total-reject only.
    const appIdx = player.indexOf('reason: "appStateChange"');
    const appSlice = player.slice(appIdx, appIdx + 900);
    expect(appSlice).toContain("autoplayRejectedRef.current = false");
    expect(appSlice).not.toContain(
      "audibleAutoplayBlockedRef.current = false",
    );
  });

  it("clears audible latch on manual play, unmute, and media-key", () => {
    expect(player).toContain('shouldResetAudibleAutoplayBlocked("manual-play")');
    expect(player).toContain(
      'shouldResetAudibleAutoplayBlocked("explicit-unmute")',
    );
    expect(player).toContain('shouldResetAudibleAutoplayBlocked("media-key")');
  });

  it("tryPlayIfWanted assigns effective mute, not raw preference alone", () => {
    const tryBlock = player.slice(
      player.indexOf("const tryPlayIfWanted"),
      player.indexOf("const ensureHlsLoaded"),
    );
    expect(tryBlock).toContain("resolvePublishedVideoAutoplayMutePlan");
    expect(tryBlock).toContain("video.muted = initialMuted");
    expect(tryBlock).not.toContain("video.muted = preferredMuted");
    expect(tryBlock).not.toContain("setPublishedVideoSoundPreferenceMuted");
  });
});
