/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AUTH_CONTENT_RETURN_PATH_KEY,
  AUTH_CONTENT_RETURN_TTL_MS,
  clearAuthContentReturnPath,
  consumeAuthContentReturnPath,
  parseAuthContentReturnPath,
  peekAuthContentReturnPath,
  resolveAuthFinishPath,
  syncAuthContentReturnPathForAuthStart,
} from "./authContentReturnPath";

const root = join(__dirname, "../..");
const UUID = "11111111-1111-4111-8111-111111111111";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

describe("authContentReturnPath", () => {
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts only hangout/experience UUID paths", () => {
    expect(parseAuthContentReturnPath(`/hangout/${UUID}`)).toBe(
      `/hangout/${UUID}`
    );
    expect(parseAuthContentReturnPath(`/experience/${UUID}/`)).toBe(
      `/experience/${UUID}`
    );
    expect(parseAuthContentReturnPath("/hangout/not-a-uuid")).toBeNull();
    expect(parseAuthContentReturnPath("/people")).toBeNull();
    expect(parseAuthContentReturnPath("https://evil.com/x")).toBeNull();
    expect(parseAuthContentReturnPath("//evil.com")).toBeNull();
    expect(parseAuthContentReturnPath(`/hangout/${UUID}/extra`)).toBeNull();
  });

  it("remembers shared post when auth starts on content route", () => {
    const now = 1_700_000_000_000;
    syncAuthContentReturnPathForAuthStart(`/hangout/${UUID}`, now);
    expect(peekAuthContentReturnPath(now)).toBe(`/hangout/${UUID}`);
    expect(consumeAuthContentReturnPath(now)).toBe(`/hangout/${UUID}`);
    expect(peekAuthContentReturnPath(now)).toBeNull();
  });

  it("clears stale path when auth starts on ordinary routes", () => {
    const now = 1_700_000_000_000;
    syncAuthContentReturnPathForAuthStart(`/experience/${UUID}`, now);
    syncAuthContentReturnPathForAuthStart("/", now);
    expect(peekAuthContentReturnPath(now)).toBeNull();
    expect(sessionStorage.getItem(AUTH_CONTENT_RETURN_PATH_KEY)).toBeNull();
  });

  it("expires after TTL and resolveAuthFinishPath falls back", () => {
    const now = 1_700_000_000_000;
    syncAuthContentReturnPathForAuthStart(`/hangout/${UUID}`, now);
    expect(
      peekAuthContentReturnPath(now + AUTH_CONTENT_RETURN_TTL_MS + 1)
    ).toBeNull();
    syncAuthContentReturnPathForAuthStart(`/hangout/${UUID}`, now);
    expect(resolveAuthFinishPath("/", now)).toBe(`/hangout/${UUID}`);
    expect(resolveAuthFinishPath("/", now)).toBe("/");
  });

  it("survives safe storage failures", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    });
    expect(() =>
      syncAuthContentReturnPathForAuthStart(`/hangout/${UUID}`)
    ).not.toThrow();
    expect(consumeAuthContentReturnPath()).toBeNull();
    expect(resolveAuthFinishPath("/")).toBe("/");
    expect(() => clearAuthContentReturnPath()).not.toThrow();
  });
});

describe("auth content return wiring", () => {
  it("AuthCallback and App mount capture/restore helpers", () => {
    const callback = readFileSync(
      join(root, "src/pages/AuthCallback.tsx"),
      "utf8"
    );
    expect(callback).toContain("resolveAuthFinishPath");
    expect(callback).toContain("window.history.replaceState({}, \"\", path)");
    expect(callback).not.toContain('window.history.replaceState({}, "", "/")');

    const app = readFileSync(join(root, "src/App.tsx"), "utf8");
    expect(app).toContain("AuthContentReturnPathCapture");
    expect(app).toContain("<AuthContentReturnPathCapture />");

    const capture = readFileSync(
      join(root, "src/components/AuthContentReturnPathCapture.tsx"),
      "utf8"
    );
    expect(capture).toContain("syncAuthContentReturnPathForAuthStart");
    expect(capture).toContain("/auth/callback");
    expect(capture).toContain("consumeAuthContentReturnPath");
  });
});
