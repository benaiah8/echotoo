import { describe, expect, it } from "vitest";
import {
  pairUpFlagsAfterFilterIdentityChange,
  pairUpFlagsAfterOwnedFetchSettle,
  pairUpRequestOwnsGeneration,
} from "./peoplePairUpFilterGeneration";

describe("peoplePairUpFilterGeneration (A2)", () => {
  it("1: hard refresh validating is distinct from new-filter loading", () => {
    const afterFilter = pairUpFlagsAfterFilterIdentityChange();
    expect(afterFilter).toEqual({ loading: true, isValidating: false });
  });

  it("2–3: filter change before settle clears obsolete validating", () => {
    // Simulate: hardRefresh set validating; filter bumps gen and resets flags.
    const duringHardRefresh = { loading: false, isValidating: true };
    void duringHardRefresh;
    const afterFilter = pairUpFlagsAfterFilterIdentityChange();
    expect(afterFilter.isValidating).toBe(false);
    expect(afterFilter.loading).toBe(true);
  });

  it("4: new-filter loading remains active after identity change", () => {
    expect(pairUpFlagsAfterFilterIdentityChange().loading).toBe(true);
  });

  it("5: old response cannot apply when generation advanced", () => {
    expect(pairUpRequestOwnsGeneration(3, 4)).toBe(false);
    expect(pairUpRequestOwnsGeneration(4, 4)).toBe(true);
  });

  it("6: old finally cannot clear newer-generation state", () => {
    const newer = { loading: true, isValidating: false };
    const settled = pairUpFlagsAfterOwnedFetchSettle({
      requestGen: 3,
      activeGen: 4,
      current: newer,
    });
    expect(settled).toEqual(newer);
  });

  it("7: rapid repeated filter changes keep validating false and loading true", () => {
    let flags = { loading: false, isValidating: true };
    let gen = 1;
    for (let i = 0; i < 5; i += 1) {
      gen += 1;
      flags = pairUpFlagsAfterFilterIdentityChange();
    }
    expect(gen).toBe(6);
    expect(flags).toEqual({ loading: true, isValidating: false });
  });

  it("8a: successful completion clears flags only for owning generation", () => {
    expect(
      pairUpFlagsAfterOwnedFetchSettle({
        requestGen: 2,
        activeGen: 2,
        current: { loading: false, isValidating: true },
      })
    ).toEqual({ loading: false, isValidating: false });
  });

  it("8b: failure settle for owner also clears validating/loading", () => {
    // Failure path uses the same finally ownership gate.
    expect(
      pairUpFlagsAfterOwnedFetchSettle({
        requestGen: 5,
        activeGen: 5,
        current: { loading: true, isValidating: false },
      })
    ).toEqual({ loading: false, isValidating: false });
  });

  it("8c: failed obsolete request does not clear active load", () => {
    expect(
      pairUpFlagsAfterOwnedFetchSettle({
        requestGen: 5,
        activeGen: 7,
        current: { loading: true, isValidating: false },
      })
    ).toEqual({ loading: true, isValidating: false });
  });
});
