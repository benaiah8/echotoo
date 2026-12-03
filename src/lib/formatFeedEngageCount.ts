/** Abbreviate large Home/Profile engage counts so Share stays visible on narrow phones. */
export function formatFeedEngageCount(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0";
  if (n < 1000) return String(Math.floor(n));
  if (n < 10_000) {
    const tenths = Math.floor(n / 100) / 10;
    return `${tenths % 1 === 0 ? tenths.toFixed(0) : tenths.toFixed(1)}k`;
  }
  if (n < 1_000_000) return `${Math.floor(n / 1000)}k`;
  const millions = Math.floor(n / 100_000) / 10;
  return `${millions % 1 === 0 ? millions.toFixed(0) : millions.toFixed(1)}m`;
}
