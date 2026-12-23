/**
 * Resting list and rail wrappers must not carry an identity translate or a
 * resting transition. WebKit promotes a transformed wrapper that has
 * composited descendants, and a resting opacity transition contributed to
 * return-to-Home layer promotion. Translate, will-change, and the exit
 * transition apply only while a real exit animation is running.
 * Build 78 Reference keeps the previous resting translate for attribution.
 */

export function listWrapperUsesRestingTransform(
  mode: string | undefined,
): boolean {
  return mode === "build-78-reference";
}

export function listItemPresentationClass(params: {
  exiting: boolean;
  restingTransform: boolean;
  extra?: string;
}): string {
  const parts = ["overflow-visible"];
  if (params.extra) parts.push(params.extra);
  if (params.exiting) {
    parts.push(
      "ease-out",
      "duration-[280ms]",
      "transition-[opacity,transform]",
      "opacity-0",
      "-translate-y-1",
      "pointer-events-none",
      "will-change-[opacity,transform]",
    );
  } else if (params.restingTransform) {
    parts.push(
      "ease-out",
      "duration-[280ms]",
      "transition-[opacity,transform]",
      "opacity-100",
      "translate-y-0",
    );
  } else {
    parts.push("opacity-100");
  }
  return parts.join(" ");
}
