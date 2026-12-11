import { describe, expect, it } from "vitest";
import {
  shellAllowsAccountSurfaces,
  startupShellFromSession,
} from "./startupShell";

describe("startup shell", () => {
  it("keeps the splash while the session is uninitialized", () => {
    const shell = startupShellFromSession("uninitialized", false);
    expect(shell).toEqual({ kind: "pending" });
    expect(shellAllowsAccountSurfaces(shell)).toBe(false);
  });

  it("presents a confirmed guest without treating a timeout as a guest", () => {
    const guest = startupShellFromSession("guest", false);
    const hung = startupShellFromSession("uninitialized", true);
    expect(guest).toEqual({ kind: "ready", phase: "guest" });
    expect(hung).toEqual({ kind: "unresolved" });
    expect(shellAllowsAccountSurfaces(guest)).toBe(true);
    expect(shellAllowsAccountSurfaces(hung)).toBe(false);
  });

  it("presents an authenticated account and prefers a late session over the cap", () => {
    expect(startupShellFromSession("authenticated", true)).toEqual({
      kind: "ready",
      phase: "authenticated",
    });
  });
});
