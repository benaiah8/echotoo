/**
 * Discover v3 window argument. The feature flag stays off, so callers
 * keep the existing RPC object and do not send p_window.
 */
import { PEOPLE_DISCOVER_V3_ENABLED } from "../featureFlags";

export function activeDiscoverWindow(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 0 || value > 7) return null;
  return value;
}

/**
 * Returns `args` unchanged while v3 is off, or when no active window is supplied.
 * A future on-state may add p_window only for an integer 0..7.
 */
export function discoverPairUpRpcArgs<T extends Record<string, unknown>>(
  args: T,
  window?: unknown
): T {
  if (!PEOPLE_DISCOVER_V3_ENABLED) return args;
  const active = activeDiscoverWindow(window);
  if (active == null) return args;
  return { ...args, p_window: active };
}

/** Same rules with an explicit enabled bit, so tests can cover the future path. */
export function discoverPairUpRpcArgsWhen<T extends Record<string, unknown>>(
  enabled: boolean,
  args: T,
  window?: unknown
): T {
  if (!enabled) return args;
  const active = activeDiscoverWindow(window);
  if (active == null) return args;
  return { ...args, p_window: active };
}

/**
 * PostgreSQL `get_byte(decode(md5(text), 'hex'), 0) % 8`.
 * Sync and local. UUID text is ASCII, so the digest matches `md5(user_id::text)`.
 */
export function discoverWindowFromUserId(userId: string): number {
  return md5FirstByte(userId) % 8;
}

export function nextDiscoverWindow(window: number): number {
  const active = activeDiscoverWindow(window);
  if (active == null) return 0;
  return (active + 1) % 8;
}

export function discoverRankingCacheSuffixWhen(
  enabled: boolean,
  window: unknown
): string {
  if (!enabled) return "";
  const active = activeDiscoverWindow(window);
  if (active == null) return "";
  return `:w=${active}:sv4`;
}

/**
 * v3 already returns unseen rows first. Keep the displayed prefix, then
 * append the rest in server order. Do not apply a second unseen partition.
 */
export function orderDiscoverServerIds(options: {
  eligibleOrdered: readonly string[];
  previousActive: readonly string[];
  currentId: string | null;
  retiredIds?: ReadonlySet<string> | readonly string[];
}): string[] {
  const retired = new Set(
    Array.from(options.retiredIds ?? []).filter(Boolean)
  );
  const eligible = options.eligibleOrdered.filter(
    (id) => id && !retired.has(id)
  );
  const eligibleSet = new Set(eligible);
  if (options.previousActive.length === 0) return eligible;
  const prev = options.previousActive.filter((id) => eligibleSet.has(id));
  const currentIdx =
    options.currentId && options.currentId.length > 0
      ? prev.indexOf(options.currentId)
      : -1;
  const frozen = currentIdx >= 0 ? prev.slice(0, currentIdx + 1) : [...prev];
  const frozenSet = new Set(frozen);
  const rest: string[] = [];
  const used = new Set<string>();
  if (currentIdx >= 0) {
    for (const id of prev.slice(currentIdx + 1)) {
      if (!eligibleSet.has(id) || frozenSet.has(id) || used.has(id)) continue;
      used.add(id);
      rest.push(id);
    }
  }
  for (const id of eligible) {
    if (frozenSet.has(id) || used.has(id)) continue;
    used.add(id);
    rest.push(id);
  }
  return [...frozen, ...rest];
}

export function discoverRankingCacheSuffix(window: unknown): string {
  return discoverRankingCacheSuffixWhen(PEOPLE_DISCOVER_V3_ENABLED, window);
}

export function discoverDeckUsesServerOrder(
  enabled: boolean,
  scope: string
): boolean {
  return enabled === true && scope === "discover";
}

const sessionWindows = new Map<string, number>();
let sessionRevision = 0;
const sessionListeners = new Set<() => void>();

export function subscribeDiscoverSessionWindow(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

function unsubscribeDiscoverSessionNoop(): void {}

/**
 * Flag-off hooks pass this to useSyncExternalStore.
 * It does not register a listener.
 */
export function subscribeDiscoverSessionWindowForFlag(
  listener: () => void
): () => void {
  if (!PEOPLE_DISCOVER_V3_ENABLED) return unsubscribeDiscoverSessionNoop;
  return subscribeDiscoverSessionWindow(listener);
}

export function getDiscoverSessionWindowRevision(): number {
  return sessionRevision;
}

export function getDiscoverSessionWindowRevisionForFlag(): number {
  if (!PEOPLE_DISCOVER_V3_ENABLED) return 0;
  return sessionRevision;
}

export function discoverSessionListenerCount(): number {
  return sessionListeners.size;
}

function publishSessionWindow(): void {
  sessionRevision += 1;
  for (const listener of sessionListeners) listener();
}

export function peekDiscoverSessionWindow(
  userId: string | null | undefined
): number | null {
  if (!PEOPLE_DISCOVER_V3_ENABLED) return null;
  const id = (userId ?? "").trim();
  if (!id) return null;
  return sessionWindows.get(id) ?? null;
}

export function ensureDiscoverSessionWindow(userId: string): number | null {
  if (!PEOPLE_DISCOVER_V3_ENABLED) return null;
  const id = userId.trim();
  if (!id) return null;
  const existing = sessionWindows.get(id);
  if (existing != null) return existing;
  const initial = discoverWindowFromUserId(id);
  sessionWindows.set(id, initial);
  return initial;
}

/** Explicit refresh only. Hidden People keeps the current window. */
export function advanceDiscoverSessionWindow(
  userId: string,
  peopleVisible: boolean
): number | null {
  if (!PEOPLE_DISCOVER_V3_ENABLED) return null;
  const id = userId.trim();
  if (!id) return null;
  const current = sessionWindows.get(id) ?? discoverWindowFromUserId(id);
  if (!peopleVisible) {
    if (!sessionWindows.has(id)) sessionWindows.set(id, current);
    return current;
  }
  const next = nextDiscoverWindow(current);
  sessionWindows.set(id, next);
  publishSessionWindow();
  return next;
}

export function resetDiscoverSessionWindowForTests(): void {
  sessionWindows.clear();
  sessionRevision = 0;
  sessionListeners.clear();
}

/** Moves the stored window without publishing. Tests use this for a late response. */
export function setDiscoverSessionWindowForTests(
  userId: string,
  window: number
): void {
  const active = activeDiscoverWindow(window);
  const id = userId.trim();
  if (active == null || !id) return;
  sessionWindows.set(id, active);
}

function md5FirstByte(text: string): number {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i) & 0xff;
  const digest = md5(bytes);
  return digest[0] ?? 0;
}

function md5(input: Uint8Array): Uint8Array {
  const bitLength = input.length * 8;
  const withPad = input.length + 1;
  const zeroCount = (64 - ((withPad + 8) % 64)) % 64;
  const total = withPad + zeroCount + 8;
  const data = new Uint8Array(total);
  data.set(input);
  data[input.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(total - 8, bitLength >>> 0, true);
  view.setUint32(total - 4, Math.floor(bitLength / 0x100000000), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const k = new Uint32Array(64);
  for (let i = 0; i < 64; i += 1) {
    k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000);
  }
  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5,
    9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11,
    16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15,
    21,
  ];

  for (let offset = 0; offset < data.length; offset += 64) {
    const m = new Uint32Array(16);
    for (let i = 0; i < 16; i += 1) {
      m[i] = view.getUint32(offset + i * 4, true);
    }
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f = 0;
      let g = 0;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const next = d;
      d = c;
      c = b;
      const sum = (a + f + k[i] + m[g]) >>> 0;
      b = (b + ((sum << s[i]) | (sum >>> (32 - s[i])))) >>> 0;
      a = next;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return out;
}
