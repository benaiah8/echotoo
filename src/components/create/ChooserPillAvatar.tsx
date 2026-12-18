import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { optimizeImageUrl } from "../../lib/imageOptimization";
import {
  avatarDisplayUrl,
  isAdmissibleAvatarCacheValue,
  isPreloadableAvatarFace,
  resolveCircleAvatarSource,
} from "../../lib/avatarDisplayUrl";
import { isAvatarPresetValue } from "../../lib/avatarPresets";
import {
  getCachedAvatar,
  setCachedAvatar,
  preloadAvatar,
} from "../../lib/avatarCache";
import {
  avatarImgSrcMatchesExpected,
  trimAvatarFaceToken,
  type AvatarLoadIdentitySnap,
} from "../../lib/avatarImageLoadIdentity";
import { isGoogleOAuthProviderPhotoUrl } from "../../lib/people/discoverProfilePhotoSelection";
import { shouldPersistAvatarUrlToUserCache } from "../../lib/viewerAvatarPresentation";

type Props = {
  url?: string | null;
  name?: string | null;
  userId?: string | null;
  /** Override default h-9 w-14 pill dimensions (e.g. invite thread header). */
  className?: string;
  /** Override default glass-active border (e.g. invite header side pill). */
  borderClassName?: string;
  /** Stored Echo already on the caller. Not used to assign a new character. */
  echoPreset?: string | null;
  /**
   * When false, never write face tokens into `avatar_cache` for `userId`.
   * Viewer Create chrome should disable this (Arch-5C / Arch-6).
   */
  persistUrlToCache?: boolean;
};

/**
 * Horizontal pill avatar with the same “active profile tab” treatment as BottomTab:
 * blurred mirror layer + sharp foreground image, clipped to a rounded pill (not a circle).
 *
 * Identity resolution, cache admission, and stale load guards match Avatar (Arch-6).
 * Presentation (pill crop, blur mirror, optimizeImageUrl) stays Chooser-specific.
 */
const DEFAULT_PILL_CLASS =
  "relative h-9 w-14 shrink-0 overflow-hidden rounded-full border border-[var(--glass-active-border)] shadow-[var(--glass-active-shadow)]";

const DEFAULT_BORDER_CLASS =
  "border border-[var(--glass-active-border)]";

export default function ChooserPillAvatar({
  url,
  userId,
  className,
  borderClassName,
  echoPreset,
  persistUrlToCache = true,
}: Props) {
  const failedTokensRef = useRef<Set<string>>(new Set());
  const [failEpoch, setFailEpoch] = useState(0);
  const loadIdentityRef = useRef<AvatarLoadIdentitySnap>({
    userId: null,
    token: null,
    resolvedSrc: undefined,
  });

  useEffect(() => {
    failedTokensRef.current = new Set();
    setFailEpoch((n) => n + 1);
  }, [url, echoPreset, userId]);

  const displayUrl = useMemo(() => {
    const failed = failedTokensRef.current;
    const primary = trimAvatarFaceToken(url);
    const primaryOk = primary && !failed.has(primary) ? primary : null;

    const echo = trimAvatarFaceToken(echoPreset);
    const echoOk = echo && !failed.has(echo) ? echo : null;

    let cachedUrl: string | null = null;
    if (userId) {
      const cached = trimAvatarFaceToken(getCachedAvatar(userId));
      if (
        cached &&
        !failed.has(cached) &&
        isAdmissibleAvatarCacheValue(cached)
      ) {
        cachedUrl = cached;
      }
    }

    return resolveCircleAvatarSource({
      url: primaryOk,
      echoPreset: echoOk,
      cachedUrl,
    });
    // failEpoch re-reads failedTokensRef after markFailed
    // eslint-disable-next-line react-hooks/exhaustive-deps -- failEpoch intentional
  }, [userId, url, echoPreset, failEpoch]);

  useEffect(() => {
    if (!userId) return;
    if (
      !shouldPersistAvatarUrlToUserCache({
        userId,
        url,
        persistUrlToCache,
      })
    ) {
      return;
    }
    const next = trimAvatarFaceToken(url);
    if (!next || isGoogleOAuthProviderPhotoUrl(next)) return;
    if (!isAdmissibleAvatarCacheValue(next)) return;
    const cached = getCachedAvatar(userId);
    if (cached === next) return;
    // Keep a different admissible warm face until this primary paints.
    if (cached && isAdmissibleAvatarCacheValue(cached)) {
      if (isPreloadableAvatarFace(next)) preloadAvatar(next);
      return;
    }
    setCachedAvatar(userId, next);
    if (isPreloadableAvatarFace(next)) preloadAvatar(next);
  }, [userId, url, persistUrlToCache]);

  const raw = avatarDisplayUrl(displayUrl);
  const resolved =
    raw &&
    (isAvatarPresetValue(displayUrl) ? raw : optimizeImageUrl(raw, "small"));

  useLayoutEffect(() => {
    loadIdentityRef.current = {
      userId:
        typeof userId === "string" && userId.trim() ? userId.trim() : null,
      token: displayUrl ? trimAvatarFaceToken(displayUrl) || null : null,
      resolvedSrc: resolved,
    };
  }, [userId, displayUrl, resolved]);

  const markTokenFailed = (token: string | null | undefined) => {
    const t = trimAvatarFaceToken(token);
    if (!t || failedTokensRef.current.has(t)) return;
    const next = new Set(failedTokensRef.current);
    next.add(t);
    failedTokensRef.current = next;
    setFailEpoch((n) => n + 1);
  };

  const borderClass = borderClassName ?? DEFAULT_BORDER_CLASS;
  const pillClass = className
    ? `relative shrink-0 overflow-hidden rounded-full shadow-[var(--glass-active-shadow)] ${borderClass} ${className}`
    : DEFAULT_PILL_CLASS;

  return (
    <div
      className={pillClass}
      aria-hidden
      data-chooser-pill-face-token={displayUrl ?? ""}
    >
      {resolved ? (
        <>
          <div
            className="absolute inset-0 rounded-full"
            style={{
              backgroundImage: `url(${resolved})`,
              backgroundSize: "250%",
              backgroundPosition: "center",
              filter: "blur(4px)",
              opacity: 0.88,
            }}
          />
          <img
            src={resolved}
            alt=""
            className="relative z-10 h-full w-full object-cover"
            loading="eager"
            decoding="async"
            onLoad={(e) => {
              const snap = loadIdentityRef.current;
              const img = e.currentTarget;
              if (!avatarImgSrcMatchesExpected(img, snap.resolvedSrc)) return;
              const liveUser =
                typeof userId === "string" && userId.trim()
                  ? userId.trim()
                  : null;
              if (snap.userId !== liveUser) return;
              if (!snap.token) return;
              if (
                !shouldPersistAvatarUrlToUserCache({
                  userId: snap.userId,
                  url: snap.token,
                  persistUrlToCache,
                })
              ) {
                return;
              }
              setCachedAvatar(snap.userId!, snap.token);
            }}
            onError={(e) => {
              const snap = loadIdentityRef.current;
              const img = e.currentTarget;
              if (!avatarImgSrcMatchesExpected(img, snap.resolvedSrc)) return;
              const liveUser =
                typeof userId === "string" && userId.trim()
                  ? userId.trim()
                  : null;
              if (snap.userId !== liveUser) return;
              markTokenFailed(snap.token);
            }}
          />
        </>
      ) : (
        <div
          className="h-full w-full bg-[var(--surface)]"
          data-chooser-pill-avatar-empty="true"
        />
      )}
    </div>
  );
}
