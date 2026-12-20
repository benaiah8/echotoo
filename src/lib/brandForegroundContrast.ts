/**
 * WCAG contrast helpers for EchoToo brand foreground text.
 * Used by theme tests; compositing uses sRGB mixes that match CSS color-mix
 * closely enough for opaque and representative frost pairs.
 */

export type Rgb = readonly [number, number, number];

export const BRAND_YELLOW = "#f7d047";
export const BRAND_READABLE_LIGHT = "#9a4508";
export const BRAND_DARK_LIGHT = "#b45309";
export const LIGHT_BG = "#ffffff";
export const LIGHT_CANVAS = "#fffbf5";
export const LIGHT_SURFACE = "#f2f3f6";
export const LIGHT_SURFACE_2 = "#e8eaef";
export const DARK_BG = "#0b0b0c";
export const PHOTO_GATE_BACKING_WHITE_MIX = 0.96;
export const PEOPLE_PHOTO_GATE_FROST_WHITE_MIX = 0.18;

export function parseHex(hex: string): Rgb {
  const raw = hex.trim().replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) {
    throw new Error(`Expected 6-digit hex, got ${hex}`);
  }
  return [
    Number.parseInt(raw.slice(0, 2), 16),
    Number.parseInt(raw.slice(2, 4), 16),
    Number.parseInt(raw.slice(4, 6), 16),
  ];
}

function channelLuminance(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb;
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

export function contrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export function mixSrgb(base: Rgb, overlay: Rgb, overlayAmount: number): Rgb {
  const t = Math.min(1, Math.max(0, overlayAmount));
  return [
    Math.round(base[0] * (1 - t) + overlay[0] * t),
    Math.round(base[1] * (1 - t) + overlay[1] * t),
    Math.round(base[2] * (1 - t) + overlay[2] * t),
  ];
}

export function contrastHex(fgHex: string, bgHex: string): number {
  return contrastRatio(parseHex(fgHex), parseHex(bgHex));
}

export function mixHex(baseHex: string, overlayHex: string, overlayAmount: number): Rgb {
  return mixSrgb(parseHex(baseHex), parseHex(overlayHex), overlayAmount);
}

export function peoplePhotoGateFrost(photo: Rgb): Rgb {
  return mixSrgb(photo, parseHex(LIGHT_BG), PEOPLE_PHOTO_GATE_FROST_WHITE_MIX);
}

export function peoplePhotoGateBackedHeading(photo: Rgb): Rgb {
  return mixSrgb(
    peoplePhotoGateFrost(photo),
    parseHex(LIGHT_BG),
    PHOTO_GATE_BACKING_WHITE_MIX,
  );
}

export const REPRESENTATIVE_PHOTO_BACKDROPS: Record<string, Rgb> = {
  white: [255, 255, 255],
  pale: [245, 240, 230],
  sky: [186, 214, 235],
  tan: [196, 164, 132],
  skin: [224, 190, 160],
  mid: [128, 128, 128],
  darkPhoto: [40, 40, 44],
  black: [8, 8, 10],
  discoverCard: [30, 32, 38],
};
