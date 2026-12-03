/**
 * A2 wiring: filter identity change clears obsolete isValidating without
 * letting stale hardRefresh finally clear the new generation's loading.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("usePairUpCandidates filter-generation validating (A2)", () => {
  const hook = read("hooks/usePairUpCandidates.ts");
  const a1 = read("lib/people/peopleDiscoverSegmentPtr.source.test.ts");

  it("clears isValidating when filter identity invalidates generation", () => {
    expect(hook).toContain("pairUpFlagsAfterFilterIdentityChange");
    expect(hook).toContain("pairUpFlagsAfterOwnedFetchSettle");
    expect(hook).toContain("pairUpRequestOwnsGeneration");

    const filterBlock = hook.slice(
      hook.indexOf("if (seenFilterKeyRef.current !== listIdentity)"),
      hook.indexOf("const cacheSourcePostId")
    );
    expect(filterBlock).toContain("listGenerationRef.current += 1");
    expect(filterBlock).toContain("pairUpFlagsAfterFilterIdentityChange");
    expect(filterBlock).toContain("setIsValidating(flags.isValidating)");
    expect(filterBlock).toContain("setLoading(flags.loading)");
  });

  it("hardRefresh finally only clears flags for the owning generation", () => {
    const hardAt = hook.indexOf("const hardRefresh = useCallback");
    const hardEnd = hook.indexOf(
      "useEffect(() => {\n    if (!isDiscover) return;\n    return () => {\n      clearDiscoverCommentRetention",
      hardAt
    );
    const hard = hook.slice(hardAt, hardEnd > hardAt ? hardEnd : hardAt + 9000);
    expect(hard).toContain("pairUpFlagsAfterOwnedFetchSettle");
    expect(hard).toContain("requestGen: gen");
    expect(hard).toContain("activeGen: listGenerationRef.current");
    expect(hard).toContain(
      "pairUpRequestOwnsGeneration(gen, listGenerationRef.current)"
    );
    // Must not blanket-clear validating in finally without ownership.
    expect(hard).not.toContain("setIsValidating(false)");
  });

  it("soft revalidate finally is also generation-owned", () => {
    const revalidateAt = hook.indexOf("const revalidate = useCallback");
    const soft = hook.slice(revalidateAt, hook.indexOf("const refresh = useCallback"));
    expect(soft).toContain("pairUpFlagsAfterOwnedFetchSettle");
    expect(soft).toContain("requestGen: genAtStart");
  });

  it("apply paths still gate on generation (no stale overwrite)", () => {
    expect(hook).toContain("if (gen !== listGenerationRef.current) return");
    expect(hook).toContain("if (genAtStart !== listGenerationRef.current)");
    expect(hook).toContain("pairUpRequestOwnsGeneration(gen, listGenerationRef.current)");
  });

  it("9: A1 Combined/Today PTR settle contract remains", () => {
    expect(a1).toContain("commitCombinedDiscoverPtr");
    expect(a1).toContain("commitTodayDiscoverPtr");
    expect(a1).toContain("return commitCombinedDiscoverPtr()");
  });

  it("10: filter change does not invent a new RPC helper or ranking rewrite", () => {
    const filterBlock = hook.slice(
      hook.indexOf("if (seenFilterKeyRef.current !== listIdentity)"),
      hook.indexOf("const cacheSourcePostId")
    );
    expect(filterBlock).not.toContain("listPairUpCandidates");
    expect(filterBlock).not.toContain("hardRefresh(");
    expect(filterBlock).not.toContain("revalidate(");
  });
});
