/**
 * M6.6B — Source wiring for Load Older × pin-window post-await guards.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("M6.6B DirectMessagePage Load Older guards", () => {
  const page = read("src/pages/messages/DirectMessagePage.tsx");

  it("rechecks decideLoadOlderCompletion after listMessages await", () => {
    const start = page.indexOf("const handleLoadOlder");
    const end = page.indexOf("const trimmedDraft");
    const body = page.slice(start, end);
    expect(body).toContain("await listMessages(");
    expect(body).toContain("decideLoadOlderCompletion({");
    expect(body).toContain("pinWindowActive: !!pinWindowModeRef.current");
    expect(body.indexOf("await listMessages(")).toBeLessThan(
      body.indexOf("decideLoadOlderCompletion({")
    );
    expect(body.indexOf("decideLoadOlderCompletion({")).toBeLessThan(
      body.indexOf("dedupePrepend(")
    );
    expect(body.indexOf("decideLoadOlderCompletion({")).toBeLessThan(
      body.indexOf("setDmMessagesCache(")
    );
  });

  it("discards without merge/cache when decision is discard", () => {
    const start = page.indexOf("const handleLoadOlder");
    const end = page.indexOf("const trimmedDraft");
    const body = page.slice(start, end);
    expect(body).toContain('if (decision.action === "discard")');
    expect(body).toContain("pendingScrollRestoreRef.current = null");
    expect(body).toContain("loadOlderGenRef");
    expect(body).toContain("if (loadOlderGenRef.current === gen)");
    expect(body).toContain("setLoadingOlder(false)");
  });

  it("bumps loadOlderGen on conversation switch and clears loading", () => {
    expect(page).toContain("loadOlderGenRef.current += 1");
    expect(page).toContain("setLoadingOlder(false)");
  });

  it("focus reconcile also refuses post-await merge into pin window", () => {
    const start = page.indexOf("const reconcile = async");
    const end = page.indexOf("reconcileNewestRef.current = (opts)", start);
    const body = page.slice(start, end);
    expect(body).toContain("await listMessages(conversationId)");
    expect(body).toContain("if (pinWindowModeRef.current)");
    const awaitIdx = body.indexOf("await listMessages(conversationId)");
    const postAwaitGuard = body.indexOf(
      "if (pinWindowModeRef.current)",
      awaitIdx
    );
    expect(postAwaitGuard).toBeGreaterThan(awaitIdx);
    expect(postAwaitGuard).toBeLessThan(body.indexOf("mergeNewestPage(", awaitIdx));
  });
});
