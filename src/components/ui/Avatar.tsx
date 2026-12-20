// src/components/ui/Avatar.tsx
import {
  avatarDisplayUrl,
  isAdmissibleAvatarCacheValue,
  resolveCircleAvatarSource,
} from "../../lib/avatarDisplayUrl";
import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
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
import { useHomeMinimalPresentation } from "../../lib/homeMinimalPresentation";

const trimToken = trimAvatarFaceToken;
const imgSrcMatchesExpected = avatarImgSrcMatchesExpected;

export default function Avatar({
  url,
  name,
  size = 96,
  onClick,
  variant = "default",
  anonymousAvatar,
  userId, // [OPTIMIZATION: Phase 3.2] Optional userId for cache lookup
  className = "",
  tightLineBox = false,
  /** When true, omit inner click/keyboard handlers (e.g. parent row handles taps). */
  disableInnerPointer = false,
  /** When false, sets `draggable={false}` on the avatar image. Default true (browser default). */
  imageDraggable = true,
  echoPreset,
  /**
   * When false, never write `url` / loaded face into `avatar_cache` for `userId`.
   * Viewer chrome (BottomTab) must disable this so a retained prior-account URL
   * cannot poison the newly authenticated user's cache entry.
   * Feed / public cards keep the default (true): callers pass that person's URL.
   */
  persistUrlToCache = true,
}: {
  url?: string | null;
  name?: string | null;
  size?: number;
  onClick?: () => void;
  variant?: "default" | "friends" | "anon";
  anonymousAvatar?: string | null; // NEW: custom anonymous avatar
  userId?: string | null; // [OPTIMIZATION: Phase 3.2] Optional userId for cache lookup
  /** Merges onto the root wrapper (e.g. flex centering in toolbars). */
  className?: string;
  /**
   * If true, removes the extra line-box gap that can appear below the inner
   * `inline-block` shell (e.g. in dense flex rows like `DrawerProfileCard` pill).
   * Default `false` keeps prior layout everywhere else.
   */
  tightLineBox?: boolean;
  disableInnerPointer?: boolean;
  imageDraggable?: boolean;
  /** Stored Echo already on the caller. Not used to assign a new character. */
  echoPreset?: string | null;
  persistUrlToCache?: boolean;
}) {
  const homeMinimal = useHomeMinimalPresentation();
  const letter =
    variant === "anon" && anonymousAvatar
      ? anonymousAvatar.trim()
      : (name || "").trim().charAt(0).toUpperCase() || " ";
  const s = `${size}px`;
  const [showAnonymousMessage, setShowAnonymousMessage] = useState(false);

  /**
   * Semantic tokens that failed to load for this identity.
   * Cleared when authoritative props change (url / echo / userId).
   * Does not delete avatar_cache entries — only skips them for this paint path.
   */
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

  /**
   * Display precedence: anonymous → pass through.
   * Otherwise loadable primary, then a *different* admissible cached face that
   * has not failed, then Echo. Failed tokens are skipped (no retry loop).
   * Google and unresolved URLs are not photos. No preset is invented here.
   */
  const displayUrl = useMemo(() => {
    if (variant === "anon") return url ?? undefined;

    const failed = failedTokensRef.current;
    const primary = trimToken(url);
    const primaryOk =
      primary && !failed.has(primary) ? primary : null;

    const echo = trimToken(echoPreset);
    const echoOk = echo && !failed.has(echo) ? echo : null;

    let cachedUrl: string | null = null;
    if (userId) {
      const cached = trimToken(getCachedAvatar(userId));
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
  }, [variant, userId, url, echoPreset, failEpoch]);

  useEffect(() => {
    if (homeMinimal.suppress) return;
    if (!userId || variant === "anon") return;
    if (
      !shouldPersistAvatarUrlToUserCache({
        userId,
        url,
        persistUrlToCache,
      })
    ) {
      return;
    }
    const next = typeof url === "string" ? url.trim() : "";
    if (next === "" || isGoogleOAuthProviderPhotoUrl(next)) return;
    const cached = getCachedAvatar(userId);
    if (cached === next) return;
    // Keep a different admissible warm face until this primary paints
    // (onLoad). Replacing it here would erase the Arch-3 failure alternate.
    if (cached && isAdmissibleAvatarCacheValue(cached)) {
      preloadAvatar(next);
      return;
    }
    setCachedAvatar(userId, next);
    preloadAvatar(next);
  }, [userId, variant, url, persistUrlToCache, homeMinimal.suppress]);

  const resolvedAvatarSrc = avatarDisplayUrl(displayUrl);

  useLayoutEffect(() => {
    loadIdentityRef.current = {
      userId: typeof userId === "string" && userId.trim() ? userId.trim() : null,
      token: displayUrl ? trimToken(displayUrl) || null : null,
      resolvedSrc: resolvedAvatarSrc,
    };
  }, [userId, displayUrl, resolvedAvatarSrc]);

  const markTokenFailed = (token: string | null | undefined) => {
    const t = trimToken(token);
    if (!t || failedTokensRef.current.has(t)) return;
    const next = new Set(failedTokensRef.current);
    next.add(t);
    failedTokensRef.current = next;
    setFailEpoch((n) => n + 1);
  };

  const handleClick = () => {
    if (variant === "anon") {
      // Show funny anonymous message instead of navigating
      setShowAnonymousMessage(true);
      setTimeout(() => setShowAnonymousMessage(false), 3000);
    } else {
      // Normal navigation for default and friends
      onClick?.();
    }
  };

  const getBorderStyle = () => {
    switch (variant) {
      case "friends":
        return {
          border: "2px solid #22c55e",
          boxShadow: "0 0 0 1px var(--text), 0 0 8px rgba(34, 197, 94, 0.4)",
        };
      case "anon":
        return {
          border: "2px solid #ffffff",
          boxShadow: "0 0 0 1px var(--text)",
        };
      default:
        return {
          border: "none",
          boxShadow: "0 0 0 1px var(--text)",
        };
    }
  };

  const getBackgroundStyle = () => {
    if (variant === "anon") {
      return {
        background: "#000000",
        color: "#edbd00", // Theme yellow
      };
    }
    return {
      background: "var(--brand)",
      color: "var(--brand-ink)",
    };
  };

  return (
    <div className={className ? `relative ${className}` : "relative"}>
      <div
        className={`relative inline-block leading-none${
          tightLineBox ? " [vertical-align:top]" : ""
        }`}
      >
        <div
          className={`relative rounded-full overflow-hidden ${
            onClick && !disableInnerPointer
              ? "cursor-pointer hover:opacity-80 transition-opacity"
              : ""
          }`}
          style={{ width: s, height: s, ...getBorderStyle() }}
          aria-label="avatar"
          data-avatar-face-token={displayUrl ?? ""}
          {...(disableInnerPointer
            ? {}
            : {
                onClick: handleClick,
                role: onClick ? ("button" as const) : undefined,
                tabIndex: onClick ? 0 : undefined,
                onKeyDown: onClick
                  ? (e: React.KeyboardEvent<HTMLDivElement>) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleClick();
                      }
                    }
                  : undefined,
              })}
        >
          {homeMinimal.suppress ? (
            <span
              className="flex h-full w-full items-center justify-center bg-[var(--surface-2)] text-[10px] text-[var(--text)]/70"
              data-home-minimal-avatar="true"
            >
              {letter}
            </span>
          ) : resolvedAvatarSrc ? (
            <img
              src={resolvedAvatarSrc}
              alt=""
              className="w-full h-full object-cover rounded-full"
              loading="lazy"
              draggable={imageDraggable ? undefined : false}
              onLoad={(e) => {
                const snap = loadIdentityRef.current;
                const img = e.currentTarget;
                // Stale success for a prior src/user must not write cache.
                if (!imgSrcMatchesExpected(img, snap.resolvedSrc)) return;
                const liveUser =
                  typeof userId === "string" && userId.trim()
                    ? userId.trim()
                    : null;
                if (snap.userId !== liveUser) return;
                if (variant === "anon" || !snap.token) return;
                if (
                  !shouldPersistAvatarUrlToUserCache({
                    userId: snap.userId,
                    url: snap.token,
                    persistUrlToCache,
                  })
                ) {
                  return;
                }
                // Paint success ≠ cross-user authorization; only persist the
                // semantic token for the subject id that owns this request.
                setCachedAvatar(snap.userId!, snap.token);
              }}
              onError={(e) => {
                const snap = loadIdentityRef.current;
                const img = e.currentTarget;
                if (!imgSrcMatchesExpected(img, snap.resolvedSrc)) return;
                const liveUser =
                  typeof userId === "string" && userId.trim()
                    ? userId.trim()
                    : null;
                if (snap.userId !== liveUser) return;
                // Mark the semantic token that failed — keep a different
                // admissible cache alternate available for the next resolve.
                markTokenFailed(snap.token);
              }}
            />
          ) : variant === "default" ? (
            <div
              className="h-full w-full rounded-full bg-[var(--surface)]"
              data-avatar-empty="true"
            />
          ) : (
            <div
              className="flex h-full w-full select-none items-center justify-center rounded-full font-semibold leading-none"
              style={{
                ...getBackgroundStyle(),
                fontSize: Math.max(12, Math.round((size ?? 48) * 0.45)) + "px",
                lineHeight: 1,
              }}
            >
              {variant === "anon" && !anonymousAvatar ? (
                <svg
                  width={Math.max(16, Math.round((size ?? 48) * 0.4))}
                  height={Math.max(16, Math.round((size ?? 48) * 0.4))}
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  style={{
                    filter: "drop-shadow(0 2px 4px rgba(237, 189, 0, 0.3))",
                  }}
                >
                  {/* Hat shadow */}
                  <path
                    d="M6 12C6 8.5 8.5 6 12 6C15.5 6 18 8.5 18 12L20 12C20 7.5 16.5 4 12 4C7.5 4 4 7.5 4 12L6 12Z"
                    fill="rgba(237, 189, 0, 0.2)"
                    transform="translate(0, 1)"
                  />
                  {/* Hat brim */}
                  <path
                    d="M4 12C4 8.5 6.5 6 10 6H14C17.5 6 20 8.5 20 12C20 15.5 17.5 18 14 18H10C6.5 18 4 15.5 4 12Z"
                    fill="#edbd00"
                    stroke="#edbd00"
                    strokeWidth="0.5"
                  />
                  {/* Hat crown */}
                  <path
                    d="M7 12C7 9.5 8.5 8 11 8H13C15.5 8 17 9.5 17 12C17 14.5 15.5 16 13 16H11C8.5 16 7 14.5 7 12Z"
                    fill="#edbd00"
                  />
                </svg>
              ) : (
                letter
              )}
            </div>
          )}
        </div>
      </div>

      {/* Anonymous message panel */}
      {showAnonymousMessage && variant === "anon" && (
        <div className="fixed top-4 right-4 z-50 animate-slide-in-right">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4 shadow-lg max-w-xs">
            <div className="text-center">
              <div className="text-2xl mb-2">🤫</div>
              <div className="text-sm text-[var(--text)]/90 font-medium">
                Don't be nosy! 😄
              </div>
              <div className="text-xs text-[var(--text)]/70 mt-1">
                Mind your own business, detective!
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
