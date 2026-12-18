/**
 * Shared paint-load identity guards for Avatar and ChooserPillAvatar (Arch-3 / Arch-6).
 * Prevents stale onLoad/onError from writing or failing the wrong subject/src.
 */

export function trimAvatarFaceToken(
  value: string | null | undefined,
): string {
  return typeof value === "string" ? value.trim() : "";
}

export function avatarImgSrcMatchesExpected(
  img: HTMLImageElement,
  expectedResolved: string | undefined,
): boolean {
  if (!expectedResolved) return false;
  const current = img.currentSrc || img.src || "";
  if (!current) return false;
  if (current === expectedResolved) return true;
  try {
    const abs = new URL(
      expectedResolved,
      typeof window !== "undefined" ? window.location.href : "http://localhost/",
    ).href;
    return current === abs;
  } catch {
    return false;
  }
}

export type AvatarLoadIdentitySnap = {
  userId: string | null;
  token: string | null;
  resolvedSrc: string | undefined;
};
