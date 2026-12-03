// src/components/ui/CachedAvatar.tsx
import { useState, useEffect, useMemo } from "react";
import {
  avatarDisplayUrl,
  resolveCircleAvatarSource,
} from "../../lib/avatarDisplayUrl";
import {
  getCachedAvatar,
  setCachedAvatar,
  preloadAvatar,
  clearCachedAvatar,
} from "../../lib/avatarCache";

interface CachedAvatarProps {
  profileId: string;
  avatarUrl: string | null;
  /** Stored Echo already on the caller. Not used to assign a new character. */
  echoPreset?: string | null;
  className?: string;
  alt?: string;
}

export default function CachedAvatar({
  profileId,
  avatarUrl,
  echoPreset,
  className = "w-9 h-9 rounded-full object-cover",
  alt = "Profile picture",
}: CachedAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  /** Loadable upload wins. A stored Echo is used when that upload cannot be shown. */
  const resolvedSource = useMemo(() => {
    return (
      resolveCircleAvatarSource({
        url: imgFailed ? null : avatarUrl,
        echoPreset,
        cachedUrl: imgFailed ? null : getCachedAvatar(profileId),
      }) ?? null
    );
  }, [profileId, avatarUrl, echoPreset, imgFailed]);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl, echoPreset, profileId]);

  useEffect(() => {
    if (resolvedSource == null || String(resolvedSource).trim() === "") return;
    const cached = getCachedAvatar(profileId);
    if (cached !== resolvedSource) {
      setCachedAvatar(profileId, resolvedSource);
      preloadAvatar(resolvedSource);
    }
  }, [profileId, resolvedSource]);

  const resolved = avatarDisplayUrl(resolvedSource);
  if (!resolvedSource || !resolved) {
    return <div className={`${className} bg-white/15`} />;
  }

  return (
    <img
      src={resolved}
      className={className}
      alt={alt}
      onLoad={() => {
        setCachedAvatar(profileId, resolvedSource);
      }}
      onError={() => {
        clearCachedAvatar(profileId);
        setImgFailed(true);
      }}
    />
  );
}
