/** Own-profile settings only. Blank addresses stay hidden. */
export function visibleAccountEmail(
  email: string | null | undefined
): string | null {
  if (typeof email !== "string") return null;
  const trimmed = email.trim();
  return trimmed.length > 0 ? trimmed : null;
}
